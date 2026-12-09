import { http, HttpResponse } from 'msw';

export const mockBuyer = {
  _id: '65f000000000000000000101',
  name: 'Alice Buyer',
  email: 'buyer@example.com',
  role: 'buyer',
  isVerified: true,
  isBanned: false,
};

export const mockSeller = {
  _id: '65f000000000000000000102',
  name: 'Bob Seller',
  email: 'seller@example.com',
  role: 'seller',
  isVerified: true,
  isBanned: false,
};

export const mockAdmin = {
  _id: '65f000000000000000000103',
  name: 'Clara Admin',
  email: 'admin@example.com',
  role: 'admin',
  isVerified: true,
  isBanned: false,
};

export const handlers = [
  http.options('http://localhost:5000/*', () =>
    new HttpResponse(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-EscrowX-CSRF,Idempotency-Key',
      },
    })
  ),
  http.post('http://localhost:5000/api/auth/refresh-token', () =>
    HttpResponse.json({ message: 'No active refresh token' }, { status: 401 })
  ),
  http.post('http://localhost:5000/api/auth/login', async ({ request }) => {
    const body = await request.json();
    if (body?.email === 'seller@example.com') {
      return HttpResponse.json({
        success: true,
        data: { user: mockSeller, accessToken: 'mock-access-seller' },
      });
    }
    return HttpResponse.json({
      success: true,
      data: { user: mockBuyer, accessToken: 'mock-access-buyer' },
    });
  }),
  http.post('http://localhost:5000/api/auth/logout', () =>
    new HttpResponse(null, { status: 204 })
  ),
  http.get('http://localhost:5000/api/products', () =>
    HttpResponse.json({
      success: true,
      data: {
        products: [
          {
            _id: '65f000000000000000000201',
            title: 'MacBook Pro 14 M3',
            priceInPaise: 12500000,
            category: 'Electronics',
            condition: 'like-new',
            status: 'active',
            seller: { _id: mockSeller._id, name: mockSeller.name, rating: { average: 4.9, count: 4 } },
          },
        ],
        total: 1,
        page: 1,
        totalPages: 1,
      },
    })
  ),
];
