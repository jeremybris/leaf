package io.github.jeremybris.leaf;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OnnxValue;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;

/**
 * What Leaf's program (which runs in Node inside the app) cannot do itself on Android and the phone can: run the colorization model
 * (ONNX Runtime for Android) and turn a picture into pixels and pixels into a PNG. On Windows these are a native Node module and Electron's
 * nativeImage. Node asks over a socket on 127.0.0.1 that only it knows the port and the word of (android/node/native-service.cjs):
 *   POST /decode            a JPEG, PNG or WebP              -> width, height (two int32) and the pixels as B, G, R, A
 *   POST /encode?w=&h=      pixels as B, G, R, A             -> a PNG
 *   POST /load?path=        a model file                     -> its number
 *   POST /run?id=           int32 n, a JSON header of n bytes ({ inputs: [{ name, dims }] }), then the float32 values of each input
 *                                                            -> the same shape, with { outputs: [{ name, dims }] }
 *   POST /release?id=
 * Numbers are little-endian.
 */
final class NativeService {
    private static final String TAG = "LeafNative";
    private final ServerSocket server;
    private final String token;
    private final ExecutorService workers = Executors.newFixedThreadPool(4);   // (a summary being written holds one for minutes; pictures and the colorization model go on beside it)
    private final Map<Integer, OrtSession> sessions = new HashMap<>();
    private OrtEnvironment environment;
    private int nextSession = 1;

    NativeService() throws Exception {
        server = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"));
        byte[] random = new byte[24];
        new SecureRandom().nextBytes(random);
        StringBuilder word = new StringBuilder();
        for (byte b : random) word.append(String.format("%02x", b));
        token = word.toString();
        Thread accept = new Thread(this::acceptLoop, "leaf-native");
        accept.setDaemon(true);
        accept.start();
    }

    /** "port:word", handed to Node in the environment. */
    String address() { return server.getLocalPort() + ":" + token; }

    private void acceptLoop() {
        while (!server.isClosed()) {
            try { final Socket socket = server.accept(); workers.execute(() -> serve(socket)); }
            catch (Exception error) { if (!server.isClosed()) Log.w(TAG, "accept", error); }
        }
    }

    private static String readLine(InputStream in) throws Exception {
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        for (int c; (c = in.read()) >= 0; ) { if (c == '\n') break; if (c != '\r') line.write(c); if (line.size() > 8192) throw new Exception("line too long"); }
        return line.toString("UTF-8");
    }

    private void serve(Socket socket) {
        try (Socket s = socket) {
            s.setTcpNoDelay(true);
            s.setSoTimeout(30000);   // (a connection that says nothing does not hold one of the workers; a summary being written only writes)
            DataInputStream in = new DataInputStream(new java.io.BufferedInputStream(s.getInputStream(), 1 << 16));
            String[] request = readLine(in).split(" ");
            int length = 0; String word = "";
            for (String header; !(header = readLine(in)).isEmpty(); ) {
                int colon = header.indexOf(':'); if (colon < 0) continue;
                String name = header.substring(0, colon).trim().toLowerCase(), value = header.substring(colon + 1).trim();
                if (name.equals("content-length")) length = Integer.parseInt(value);
                else if (name.equals("x-leaf-token")) word = value;
            }
            OutputStream out = s.getOutputStream();
            if (request.length < 2 || !"POST".equals(request[0]) || !token.equals(word) || length < 0 || length > 512 * 1024 * 1024) { reply(out, 403, "text/plain", "no".getBytes(StandardCharsets.UTF_8)); return; }
            byte[] body = new byte[length];
            in.readFully(body);
            String target = request[1], path = target.contains("?") ? target.substring(0, target.indexOf('?')) : target;
            Map<String, String> query = new HashMap<>();
            if (target.contains("?")) for (String pair : target.substring(target.indexOf('?') + 1).split("&")) { int eq = pair.indexOf('='); if (eq > 0) query.put(pair.substring(0, eq), java.net.URLDecoder.decode(pair.substring(eq + 1), "UTF-8")); }
            if (path.equals("/llm/generate")) { generate(out, query, body); return; }
            try {
                byte[] answer;
                switch (path) {
                    case "/llm/available": answer = (LlamaBridge.available() ? "yes" : "no").getBytes(StandardCharsets.UTF_8); break;
                    case "/llm/load": answer = String.valueOf(loadLanguageModel(query.get("path"))).getBytes(StandardCharsets.UTF_8); break;
                    case "/llm/release": releaseLanguageModel(Long.parseLong(query.get("id"))); answer = "ok".getBytes(StandardCharsets.UTF_8); break;
                    case "/decode": answer = decode(body); break;
                    case "/encode": answer = encode(body, Integer.parseInt(query.get("w")), Integer.parseInt(query.get("h"))); break;
                    case "/load": answer = String.valueOf(load(query.get("path"))).getBytes(StandardCharsets.UTF_8); break;
                    case "/run": answer = run(Integer.parseInt(query.get("id")), body); break;
                    case "/release": release(Integer.parseInt(query.get("id"))); answer = "ok".getBytes(StandardCharsets.UTF_8); break;
                    default: reply(out, 404, "text/plain", "not found".getBytes(StandardCharsets.UTF_8)); return;
                }
                reply(out, 200, "application/octet-stream", answer);
            } catch (Throwable error) {
                Log.w(TAG, path, error);
                reply(out, 500, "text/plain", String.valueOf(error.getMessage() == null ? error.toString() : error.getMessage()).getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception error) { Log.w(TAG, "serve", error); }
    }

    private static void reply(OutputStream out, int status, String type, byte[] body) throws Exception {
        out.write(("HTTP/1.1 " + status + " " + (status == 200 ? "OK" : "Error") + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    // ---- the local language model (summaries): llama.cpp, through LlamaBridge ----
    //   POST /llm/available                                    -> "yes" or "no" (an app built without llama.cpp)
    //   POST /llm/load?path=      a GGUF file                  -> its number
    //   POST /llm/generate?id=&ctx=&max=&temp=   int32 n, the system prompt of n bytes, then the prompt (UTF-8)
    //                             -> frames as the answer is written, each one a byte (0 still working, 1 a piece of text, 2 done, 3 failed:
    //                                the reason) and an int32 length and that many bytes. Closing the connection stops the work.
    //   POST /llm/release?id=
    private final java.util.Set<Long> languageModels = new java.util.HashSet<>();
    private final Object languageLock = new Object();   // (one answer at a time; a model is not let go while it writes)

    private long loadLanguageModel(String path) throws Exception {
        if (!LlamaBridge.available()) throw new Exception("Summaries by the local language model are not in this build of Leaf.");
        if (path == null || !new java.io.File(path).isFile()) throw new Exception("The model file is not there.");
        synchronized (languageLock) {
            long model = LlamaBridge.load(path);
            if (model == 0) throw new Exception("The language model could not be loaded. There may be too little free memory, or the file is damaged.");
            languageModels.add(model);
            Log.i(TAG, "loaded " + new java.io.File(path).getName());
            return model;
        }
    }

    private void releaseLanguageModel(long model) {
        synchronized (languageLock) { if (languageModels.remove(model)) LlamaBridge.free(model); }
    }

    private static void frame(OutputStream out, int kind, byte[] bytes) throws Exception {
        ByteBuffer head = ByteBuffer.allocate(5).order(ByteOrder.LITTLE_ENDIAN);
        head.put((byte) kind).putInt(bytes.length);
        out.write(head.array()); out.write(bytes); out.flush();
    }

    private void generate(OutputStream out, Map<String, String> query, byte[] body) throws Exception {
        out.write("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
        out.flush();
        String problem;
        try {
            long model = Long.parseLong(query.get("id"));
            ByteBuffer in = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN);
            byte[] system = new byte[in.getInt()]; in.get(system);
            byte[] user = new byte[in.remaining()]; in.get(user);
            int context = Integer.parseInt(query.get("ctx")), max = Integer.parseInt(query.get("max"));
            float temperature = Float.parseFloat(query.get("temp"));
            int threads = Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 1));
            synchronized (languageLock) {
                if (!languageModels.contains(model)) problem = "The language model is not loaded.";
                else problem = LlamaBridge.generate(model, system, user, context, max, temperature, threads, bytes -> {
                    try { frame(out, bytes.length == 0 ? 0 : 1, bytes); return true; } catch (Exception gone) { return false; }   // (the connection closed: stop)
                });
            }
        } catch (Throwable error) { Log.w(TAG, "/llm/generate", error); problem = String.valueOf(error.getMessage() == null ? error.toString() : error.getMessage()); }
        try { if (problem == null) frame(out, 2, new byte[0]); else frame(out, 3, problem.getBytes(StandardCharsets.UTF_8)); } catch (Exception gone) { /* (nobody is listening any more) */ }
    }

    // ---- pictures ----
    private static byte[] decode(byte[] picture) throws Exception {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap bitmap = BitmapFactory.decodeByteArray(picture, 0, picture.length, options);
        if (bitmap == null) throw new Exception("The page could not be decoded.");
        int width = bitmap.getWidth(), height = bitmap.getHeight();
        int[] pixels = new int[width * height];
        bitmap.getPixels(pixels, 0, width, 0, 0, width, height);
        bitmap.recycle();
        ByteBuffer out = ByteBuffer.allocate(8 + pixels.length * 4).order(ByteOrder.LITTLE_ENDIAN);
        out.putInt(width).putInt(height);
        out.asIntBuffer().put(pixels);   // an ARGB int written little-endian is the bytes B, G, R, A
        return out.array();
    }

    private static byte[] encode(byte[] bgra, int width, int height) throws Exception {
        if (width <= 0 || height <= 0 || (long) width * height * 4 != bgra.length) throw new Exception("The pixels do not fit the size.");
        int[] pixels = new int[width * height];
        ByteBuffer.wrap(bgra).order(ByteOrder.LITTLE_ENDIAN).asIntBuffer().get(pixels);
        Bitmap bitmap = Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888);
        ByteArrayOutputStream png = new ByteArrayOutputStream(width * height);
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, png);
        bitmap.recycle();
        return png.toByteArray();
    }

    // ---- the model ----
    private synchronized int load(String path) throws Exception {
        if (path == null || !new java.io.File(path).isFile()) throw new Exception("The model file is not there.");
        if (environment == null) environment = OrtEnvironment.getEnvironment();
        OrtSession.SessionOptions options = new OrtSession.SessionOptions();
        options.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
        options.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() - 1)));
        // A phone has little memory to spare: the runtime does not keep a growing pool of its own (it took gigabytes for one page), it asks for
        // what a page needs and gives it back.
        options.setCPUArenaAllocator(false);
        options.setMemoryPatternOptimization(false);
        OrtSession session = environment.createSession(path, options);
        int id = nextSession++;
        sessions.put(id, session);
        Log.i(TAG, "loaded " + new java.io.File(path).getName() + ": native heap " + (android.os.Debug.getNativeHeapAllocatedSize() >> 20) + " MB");
        return id;
    }

    private synchronized void release(int id) {
        OrtSession session = sessions.remove(id);
        if (session != null) try { session.close(); } catch (Exception ignored) { }
    }

    private byte[] run(int id, byte[] body) throws Exception {
        OrtSession session;
        synchronized (this) { session = sessions.get(id); }
        if (session == null) throw new Exception("The model is not loaded.");
        ByteBuffer in = ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN);
        byte[] headerBytes = new byte[in.getInt()];
        in.get(headerBytes);
        JSONArray inputs = new JSONObject(new String(headerBytes, StandardCharsets.UTF_8)).getJSONArray("inputs");
        Map<String, OnnxTensor> feeds = new LinkedHashMap<>();
        try {
            for (int i = 0; i < inputs.length(); i++) {
                JSONObject input = inputs.getJSONObject(i);
                JSONArray dims = input.getJSONArray("dims");
                long[] shape = new long[dims.length()];
                int count = 1;
                for (int d = 0; d < shape.length; d++) { shape[d] = dims.getLong(d); count *= (int) shape[d]; }
                ByteBuffer direct = ByteBuffer.allocateDirect(count * 4).order(ByteOrder.nativeOrder());
                direct.put(body, in.position(), count * 4);
                direct.rewind();
                in.position(in.position() + count * 4);
                feeds.put(input.getString("name"), OnnxTensor.createTensor(environment, direct.asFloatBuffer(), shape));
            }
            try (OrtSession.Result result = session.run(feeds)) {
                JSONArray outputs = new JSONArray();
                java.util.List<FloatBuffer> values = new java.util.ArrayList<>();
                int total = 0;
                for (Map.Entry<String, OnnxValue> entry : result) {
                    if (!(entry.getValue() instanceof OnnxTensor)) continue;
                    OnnxTensor tensor = (OnnxTensor) entry.getValue();
                    FloatBuffer floats = tensor.getFloatBuffer();
                    if (floats == null) continue;
                    JSONArray dims = new JSONArray();
                    for (long d : tensor.getInfo().getShape()) dims.put(d);
                    outputs.put(new JSONObject().put("name", entry.getKey()).put("dims", dims));
                    values.add(floats);
                    total += floats.remaining();
                }
                byte[] header = new JSONObject().put("outputs", outputs).toString().getBytes(StandardCharsets.UTF_8);
                ByteBuffer out = ByteBuffer.allocate(4 + header.length + total * 4).order(ByteOrder.LITTLE_ENDIAN);
                out.putInt(header.length).put(header);
                for (FloatBuffer floats : values) { out.asFloatBuffer().put(floats); out.position(out.position() + floats.limit() * 4); }
                return out.array();
            }
        } finally { for (OnnxTensor tensor : feeds.values()) try { tensor.close(); } catch (Exception ignored) { } }
    }
}
