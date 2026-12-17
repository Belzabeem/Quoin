import { AuditListener } from './audit.listener';
import { AuditService } from './audit.service';

describe('audit chain', () => {
  const build = () => {
    const logs: any[] = [];
    const repo = (store: any[]) => ({
      create: (value: any) => value,
      save: async (value: any) => {
        // Random ids must not decide the chain order.
        const saved = { ...value, id: `${100 - store.length}` };
        store.push(saved);
        return saved;
      },
      findOne: async () => store[store.length - 1] ?? null,
      find: async () => [...store],
    });
    const service = new AuditService(
      repo(logs) as any,
      repo([]) as any,
      { get: (_: string, fallback: unknown) => fallback } as any,
    );
    return { logs, service };
  };

  it('links every concurrent event to the one before it', async () => {
    const { logs, service } = build();
    const listener = new AuditListener(service);

    await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        listener.handleAudit({ action_type: `A${n}`, actor_id: 'u' }),
      ),
    );

    expect(logs.map((l) => l.action_type)).toEqual([
      'A1',
      'A2',
      'A3',
      'A4',
      'A5',
    ]);
    await expect(service.verifyAuditChain()).resolves.toMatchObject({
      valid: true,
      checkedEntries: 5,
    });
  });

  it('reports the first altered record without changing data', async () => {
    const { logs, service } = build();
    for (const action of ['A', 'B', 'C']) {
      await service.logAction(action, 'u', 'e', { amount: 1 });
    }
    logs[1].metadata = { amount: 999 };
    const snapshot = JSON.stringify(logs);

    const result = await service.verifyAuditChain();

    expect(result.firstInvalid).toMatchObject({ id: logs[1].id, index: 1 });
    expect(JSON.stringify(logs)).toBe(snapshot);
  });
});
