// For the tests that look at colours in the rules of style.css: every colour of the style sheet is a custom property named after the colour it has today (--t-<kind><anchor><surface>-<hex>, 1.9.14),
// so that the colours chosen in Settings > Customization can be written over them. This puts the colours back into the text.
export const withColors = css => css.replace(/var\(--t-[a-z0-9]+-([0-9a-f]{6}|[0-9a-f]{8})\)/g, '#$1');
