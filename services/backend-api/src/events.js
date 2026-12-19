export class EventHub {
  constructor() {
    this.clients = new Map(); // userId -> Set<res>
    this.totalEventsPublished = 0;
  }

  subscribe(userId, res) {
    if (!this.clients.has(userId)) {
      this.clients.set(userId, new Set());
    }
    this.clients.get(userId).add(res);

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestamp: Date.now() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 20_000);

    return () => {
      clearInterval(keepAlive);
      const set = this.clients.get(userId);
      if (set) {
        set.delete(res);
        if (set.size === 0) this.clients.delete(userId);
      }
    };
  }

  publish(userId, eventName, payload) {
    this.totalEventsPublished += 1;
    const set = this.clients.get(userId);
    if (!set || set.size === 0) return 0;
    const chunk = `event: ${eventName}\ndata: ${JSON.stringify({
      type: eventName,
      timestamp: new Date().toISOString(),
      payload,
    })}\n\n`;
    let delivered = 0;
    for (const res of set) {
      try {
        res.write(chunk);
        delivered += 1;
      } catch {
        set.delete(res);
      }
    }
    return delivered;
  }

  getStats() {
    let connections = 0;
    for (const set of this.clients.values()) connections += set.size;
    return {
      activeUsers: this.clients.size,
      activeConnections: connections,
      totalEventsPublished: this.totalEventsPublished,
    };
  }
}
