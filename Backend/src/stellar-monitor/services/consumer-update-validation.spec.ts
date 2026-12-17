import { BadRequestException } from '@nestjs/common';
import { ConsumerManagementService } from './consumer-management.service';

describe('consumer update validation', () => {
  const build = () => {
    const stored = { id: 'c1', name: 'a', timeoutMs: 5000, maxRetries: 5 };
    const save = jest.fn(async (value) => value);
    const service = new ConsumerManagementService(
      { findOne: async () => stored, save } as any,
      { encrypt: (value: string) => `enc:${value}` } as any,
    );
    return { service, stored, save };
  };

  it.each([
    { timeoutMs: 999 },
    { maxRetries: 21 },
    { url: 'http://127.0.0.1/hook' },
    { secret: '' },
  ])('rejects %j without changing the consumer', async (change) => {
    const { service, stored, save } = build();
    const before = { ...stored };

    await expect(
      service.updateConsumer('c1', { name: 'b', ...change }),
    ).rejects.toThrow(BadRequestException);

    expect(stored).toEqual(before);
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    { timeoutMs: 1000, maxRetries: 0 },
    { timeoutMs: 30000, maxRetries: 20 },
  ])('accepts boundary values %j', async (change) => {
    const { service } = build();

    await expect(service.updateConsumer('c1', change)).resolves.toMatchObject(
      change,
    );
  });
});
