export function failAfter(target, method, callNumber = 1, errFactory = () => new Error('Injected fault')) {
  const original = target[method];
  let count = 0;
  target[method] = async function (...args) {
    count += 1;
    if (count === callNumber) {
      throw errFactory();
    }
    return original.apply(this, args);
  };
  return () => {
    target[method] = original;
  };
}
