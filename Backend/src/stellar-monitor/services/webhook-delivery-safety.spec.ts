import { createHmac } from 'crypto';
import { WebhookDeliveryService } from './webhook-delivery.service';

const event = {
  id: 'e1',
  eventType: 'payment',
  timestamp: new Date('2026-01-01T00:00:00.000Z'),
  payload: { note: 'café' },
} as any;
const consumer = {
  id: 'c1',
  url: 'https://8.8.8.8/hook',
  secret: 'stored',
  maxRetries: 3,
  timeoutMs: 5000,
} as any;

const build = (queue: any = {}) =>
  new WebhookDeliveryService(
    queue,
    {
      getActiveConsumers: async () => [consumer],
      getDecryptedSecret: async () => 'topsecret',
    } as any,
    {} as any,
  );

describe('webhook delivery safety', () => {
  it('can queue again after an insertion failure', async () => {
    const add = jest
      .fn()
      .mockRejectedValueOnce(new Error('redis down'))
      .mockResolvedValue({});
    const service = build({ add });

    await expect(service.queueEventForDelivery(event)).rejects.toThrow(
      'redis down',
    );
    await service.queueEventForDelivery(event);

    expect(add).toHaveBeenCalledTimes(2);
  });

  it('signs the transmitted bytes and refuses redirects', async () => {
    const post = jest.fn().mockResolvedValue({ status: 200 });
    const service = build();
    (service as any).httpClient = { post };

    await (service as any).attemptDelivery(event, consumer, 1);

    const [, body, config] = post.mock.calls[0];
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(config.maxRedirects).toBe(0);
    expect(config.headers[WebhookDeliveryService.SIGNATURE_HEADER]).toBe(
      createHmac('sha256', 'topsecret').update(body).digest('hex'),
    );
  });

  it('reports a redirect response as a failed delivery', async () => {
    const service = build();
    (service as any).httpClient = {
      post: jest.fn().mockRejectedValue(
        Object.assign(new Error('Request failed with status code 302'), {
          response: { status: 302 },
        }),
      ),
    };

    await expect(
      (service as any).attemptDelivery(event, consumer, 1),
    ).resolves.toMatchObject({ success: false, statusCode: 302 });
  });
});
