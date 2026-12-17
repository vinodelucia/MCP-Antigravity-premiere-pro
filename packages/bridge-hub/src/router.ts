import type { BridgeBackend, CapabilityId, ClientRole, PreferredBackend } from '@premiere-studio/contracts';

export interface ConnectedSession {
  id: string;
  backend: BridgeBackend;
  clientRole: ClientRole;
  extensionVersion: string;
  premiereVersion: string;
  capabilities: Set<CapabilityId>;
  connectedAt: string;
  lastHeartbeatAt: string;
}

export interface RouteDecision {
  backend: BridgeBackend;
  session: ConnectedSession;
}

export class CapabilityRouter {
  private sessions = new Map<BridgeBackend, ConnectedSession>();

  register(session: ConnectedSession): void {
    this.sessions.set(session.backend, session);
  }

  unregister(backend: BridgeBackend, sessionId?: string): void {
    const current = this.sessions.get(backend);
    if (!current) return;
    if (sessionId && current.id !== sessionId) return;
    this.sessions.delete(backend);
  }

  touchHeartbeat(backend: BridgeBackend, sessionId: string): void {
    const current = this.sessions.get(backend);
    if (current && current.id === sessionId) {
      current.lastHeartbeatAt = new Date().toISOString();
    }
  }

  getSession(backend: BridgeBackend): ConnectedSession | undefined {
    return this.sessions.get(backend);
  }

  listSessions(): Array<{
    backend: BridgeBackend;
    clientRole: ClientRole;
    extensionVersion: string;
    premiereVersion: string;
    capabilities: CapabilityId[];
    connectedAt: string;
    lastHeartbeatAt: string;
  }> {
    return Array.from(this.sessions.values()).map((s) => ({
      backend: s.backend,
      clientRole: s.clientRole,
      extensionVersion: s.extensionVersion,
      premiereVersion: s.premiereVersion,
      capabilities: Array.from(s.capabilities),
      connectedAt: s.connectedAt,
      lastHeartbeatAt: s.lastHeartbeatAt
    }));
  }

  getAggregatedCapabilities(): Record<CapabilityId, BridgeBackend[]> {
    const map = {} as Record<CapabilityId, BridgeBackend[]>;
    for (const session of this.sessions.values()) {
      for (const cap of session.capabilities) {
        if (!map[cap]) map[cap] = [];
        map[cap].push(session.backend);
      }
    }
    return map;
  }

  /**
   * Selects the best connected backend for a given capability.
   * Policy: prefer UXP when connected and capable; fall back to CEP otherwise.
   * Explicit preferredBackend ('uxp' | 'cep') strictly constrains selection.
   */
  selectBackend(
    requiredCapability?: CapabilityId,
    preferred: PreferredBackend = 'auto'
  ): RouteDecision | null {
    const order: BridgeBackend[] =
      preferred === 'uxp' ? ['uxp'] : preferred === 'cep' ? ['cep'] : ['uxp', 'cep'];

    for (const backend of order) {
      const session = this.sessions.get(backend);
      if (!session) continue;
      if (!requiredCapability || session.capabilities.has(requiredCapability)) {
        return { backend, session };
      }
    }

    return null;
  }
}
