import { DeliveryStatus } from '../types/stellar.types';
import { WebhookDeliveryService } from './webhook-delivery.service';

describe('per-consumer retry limit', () => {
  it.each([2, 8])('dead-letters on attempt %i', async (maxRetries) => {
    const updateEventStatus = jest.fn().mockResolvedValue(undefined);
    const service = new WebhookDeliveryService(
      {} as any,
      {
        updateDeliveryStats: jest.fn(),
        recordDeliveryProgress: jest.fn(),
      } as any,
      { updateEventStatus } as any,
    );
    const fail = (attempt: number) =>
      (service as any).handleFailedDelivery(
        { id: 'e' },
        { id: 'c', maxRetries },
        { success: false, errorMessage: 'boom' },
        attempt,
      );

    await fail(maxRetries - 1);
    expect(updateEventStatus).toHaveBeenLastCalledWith(
      'e',
      DeliveryStatus.RETRYING,
      'c',
      'boom',
    );

    await fail(maxRetries);
    expect(updateEventStatus).toHaveBeenLastCalledWith(
      'e',
      DeliveryStatus.DEAD_LETTER,
      'c',
      'boom',
    );
  });
});
