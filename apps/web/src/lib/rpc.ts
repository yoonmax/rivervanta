/** Minimal promise-based request/response RPC over postMessage. */
export interface RpcRequest<T = unknown> {
  readonly id: number;
  readonly type: string;
  readonly payload: T;
}

export interface RpcResponse<T = unknown> {
  readonly id: number;
  readonly ok: boolean;
  readonly result?: T;
  readonly error?: string;
}

export class WorkerClient {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();

  constructor(private readonly worker: Worker) {
    worker.onmessage = (ev: MessageEvent<RpcResponse>) => {
      const p = this.pending.get(ev.data.id);
      if (!p) return;
      this.pending.delete(ev.data.id);
      if (ev.data.ok) p.resolve(ev.data.result);
      else p.reject(new Error(ev.data.error ?? 'Worker error'));
    };
    worker.onerror = (ev) => {
      for (const p of this.pending.values()) p.reject(new Error(ev.message || 'Worker crashed'));
      this.pending.clear();
    };
  }

  call<R, P = unknown>(type: string, payload: P, transfer: Transferable[] = []): Promise<R> {
    const id = this.nextId++;
    return new Promise<R>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, type, payload } satisfies RpcRequest<P>, transfer);
    });
  }

  get inFlight(): number {
    return this.pending.size;
  }

  terminate(): void {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('Worker terminated'));
    this.pending.clear();
  }
}

/** Worker-side helper: dispatches typed handlers and posts responses. */
export function serveRpc(
  handlers: Record<string, (payload: never) => unknown | Promise<unknown>>,
): void {
  self.onmessage = async (ev: MessageEvent<RpcRequest>) => {
    const { id, type, payload } = ev.data;
    const handler = handlers[type];
    try {
      if (!handler) throw new Error(`Unknown request ${type}`);
      const result = await handler(payload as never);
      (self as unknown as Worker).postMessage({ id, ok: true, result } satisfies RpcResponse);
    } catch (err) {
      (self as unknown as Worker).postMessage({
        id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      } satisfies RpcResponse);
    }
  };
}
