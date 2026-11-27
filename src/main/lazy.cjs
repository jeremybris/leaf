'use strict';
// A part of the program that is made at its first use and not at the start (2.0). lazy(make) gives a stand-in with the same
// methods: the first one that is asked for makes the real thing (make() runs once), and every call goes to it. The PDF tools are
// kept this way: their library is two hundred files that nothing needs until a PDF tool is used.
function lazy(make) {
  let made = null, done = false;
  const real = () => { if (!done) { made = make(); done = true; } return made; };
  return new Proxy({}, {
    get(_target, key) { const target = real(), value = target[key]; return typeof value === 'function' ? value.bind(target) : value; },
    has(_target, key) { return key in real(); },
  });
}

module.exports = { lazy };
