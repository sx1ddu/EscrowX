import { describe, it, expect } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server.js';
import { makeTestStore } from '../../test/testUtils.jsx';
import { refreshSession } from './session.slice.js';

const REFRESH = 'http://localhost:5000/api/auth/refresh-token';

describe('refreshSession single-flight (QA-10)', () => {
  it('sends one refresh request when several callers refresh at the same time', async () => {
    let calls = 0;
    server.use(
      http.post(REFRESH, async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 30));
        // A second concurrent request with the same (now rotated) cookie would get 409.
        if (calls > 1) {
          return HttpResponse.json({ success: false, error: { code: 'CONCURRENT_REFRESH' } }, { status: 409 });
        }
        return HttpResponse.json({
          success: true,
          data: { accessToken: 'fresh-token', user: { _id: 'u1', name: 'A', role: 'buyer' } },
        });
      })
    );
    const store = makeTestStore({ sessionStatus: 'booting' });
    // App start, OAuth callback page and StrictMode re-run all refresh at once.
    const results = await Promise.all([
      store.dispatch(refreshSession()),
      store.dispatch(refreshSession()),
      store.dispatch(refreshSession()),
    ]);

    expect(calls).toBe(1);
    expect(results.every((r) => refreshSession.fulfilled.match(r))).toBe(true);
    expect(store.getState().session.sessionStatus).toBe('authenticated');
    expect(store.getState().session.accessToken).toBe('fresh-token');
  });

  it('keeps an existing session when another tab is rotating the cookie (409)', async () => {
    server.use(
      http.post(REFRESH, () =>
        HttpResponse.json({ success: false, error: { code: 'CONCURRENT_REFRESH' } }, { status: 409 })
      )
    );
    const store = makeTestStore({
      user: { _id: 'u1', role: 'buyer' },
      accessToken: 'still-valid',
      sessionStatus: 'authenticated',
    });
    await store.dispatch(refreshSession());
    expect(store.getState().session.sessionStatus).toBe('authenticated');
    expect(store.getState().session.accessToken).toBe('still-valid');
  });
});
