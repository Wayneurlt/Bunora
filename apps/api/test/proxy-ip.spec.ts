import express from 'express';
import request from 'supertest';
import { clientIpFromProxy } from '../src/bootstrap';

/** The web app's /api proxy passes the visitor's IP; only a matching secret makes the API believe it. */
describe('Client IP from the web proxy', () => {
  const secret = 'a-long-shared-proxy-secret';
  const app = express();
  app.use(clientIpFromProxy(secret));
  app.get('/ip', (req, res) => res.json({ ip: req.ip, ips: req.ips, leaked: req.headers['x-bunora-proxy-secret'] ?? null }));

  it('uses the forwarded IP when the secret matches', async () => {
    const res = await request(app).get('/ip').set('x-bunora-proxy-secret', secret).set('x-bunora-client-ip', '41.90.10.20');
    expect(res.body).toEqual({ ip: '41.90.10.20', ips: ['41.90.10.20'], leaked: null });
  });

  it('ignores the forwarded IP with a wrong or missing secret', async () => {
    const wrong = await request(app).get('/ip').set('x-bunora-proxy-secret', 'a-long-shared-proxy-secreX').set('x-bunora-client-ip', '41.90.10.20');
    const missing = await request(app).get('/ip').set('x-bunora-client-ip', '41.90.10.20');
    for (const res of [wrong, missing]) {
      expect(res.body.ip).not.toBe('41.90.10.20');
      expect(res.body.leaked).toBeNull();
    }
  });

  it('ignores a value that is not an IP address', async () => {
    const res = await request(app).get('/ip').set('x-bunora-proxy-secret', secret).set('x-bunora-client-ip', 'not-an-ip');
    expect(res.body.ip).not.toBe('not-an-ip');
  });
});
