export async function drainOutbox(dispatcherFn) {
  if (typeof dispatcherFn === 'function') {
    return dispatcherFn();
  }
  return { processed: 0 };
}
