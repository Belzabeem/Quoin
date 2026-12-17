import { StellarEventMonitorService } from './stellar-event-monitor.service';

describe('event polling cursor', () => {
  const build = (storage: any = {}) => {
    const service = new StellarEventMonitorService(storage, {} as any);
    return service as any;
  };

  afterEach(() => jest.useRealTimers());

  it('does not advance past a failed write', async () => {
    jest.useFakeTimers();
    const service = build();
    const later = jest.fn();

    void service.enqueue('payment', '10', async () => undefined);
    void service.enqueue('payment', '11', async () => {
      throw new Error('write failed');
    });
    await service.enqueue('payment', '12', later);

    expect(service.cursors.payment).toBe('10');
    expect(later).not.toHaveBeenCalled();
  });

  it('resumes from the newest stored token after a restart', async () => {
    const service = build({
      getRecentEvents: async () => [
        { eventType: 'payment', payload: { pagingToken: '99' } },
        { eventType: 'payment', payload: { pagingToken: '100' } },
        { eventType: 'payment', payload: { simulated: true } },
      ],
    });

    await service.restoreCursors();

    expect(service.cursors).toEqual({ payment: '100', offer: 'now' });
  });
});
