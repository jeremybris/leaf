// Names compared the way people read them ("Book 2" before "Book 10", capitals and accents set aside). `a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })` builds a collator on every call, which for the
// thousands of comparisons that sorting a big library makes was the larger part of the time; one collator, made once, gives the same answers.
export const compareNames = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
