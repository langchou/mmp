// Why: the single security boundary for the bundled CLI — auth-token enforcement, metadata publication, transport orchestration.
import { RuntimeRpcMobilePairing } from './runtime-rpc-mobile-pairing'
import { publishHostDescriptor } from '../../hosts/platform-probe/host-descriptor'
import type { OrcaRuntimeRpcServerOptions } from './runtime-rpc-pairing-types'
import {
  ORCAD_IDLE_STOP_CLOSE_CODE,
  ORCAD_IDLE_STOP_CLOSE_REASON
} from '../../../../shared/remote-runtime/orcad-lifecycle/orcad-idle-stop-signal'
import type {
  WebSocketHttpApiHandler,
  WebSocketUpgradeHandler
} from '../transports/websocket/ws-transport'
import { ClusterControlPlane } from '../../../server-first/cluster/cluster-control-plane'
import {
  createServerFirstHttpHandler,
  createServerFirstStoreForRuntime,
  isServerFirstEnabled
} from '../../../server-first/server-auth-http-handler'
import {
  createWorkerRuntimeBootstrapHttpHandler,
  readWorkerRuntimeSecret,
  WORKER_BOOTSTRAP_OFFER_TTL_MS
} from '../../../server-first/worker-runtime-bootstrap-handler'

export type RuntimeRpcClientActivity = {
  openConnections: number
  requestsInFlight: number
  lastRequestAt: number
}

export class OrcaRuntimeRpcServer extends RuntimeRpcMobilePairing {
  constructor(options: OrcaRuntimeRpcServerOptions) {
    super(options)
  }

  private ensureServerFirstServices(): {
    authStore: NonNullable<OrcaRuntimeRpcServer['serverAuthStore']>
    clusterControlPlane: ClusterControlPlane
  } | null {
    if (!isServerFirstEnabled(this.webClientRoot)) {
      return null
    }
    this.serverAuthStore ??= createServerFirstStoreForRuntime(this.userDataPath)
    this.clusterControlPlane ??= new ClusterControlPlane({
      userDataPath: this.userDataPath,
      authStore: this.serverAuthStore,
      masterName: this.serverAuthStore.getServerName()
    })
    return {
      authStore: this.serverAuthStore,
      clusterControlPlane: this.clusterControlPlane
    }
  }

  protected override createServerFirstApiHandler(): WebSocketHttpApiHandler | undefined {
    const services = this.ensureServerFirstServices()
    if (services) {
      return createServerFirstHttpHandler({
        store: services.authStore,
        clusterControlPlane: services.clusterControlPlane,
        getRuntimeId: () => this.runtime.getRuntimeId(),
        mintPairingOffer: (args) => {
          const offer = this.createPairingOffer({
            address: args.address,
            name: args.name,
            scope: 'runtime',
            reach: args.reach,
            grants: [],
            freshDevice: true,
            offerTtlMs: WORKER_BOOTSTRAP_OFFER_TTL_MS
          })
          return offer.available
            ? { available: true, pairingUrl: offer.pairingUrl, endpoint: offer.endpoint }
            : { available: false, reason: offer.reason, guidance: offer.guidance }
        }
      })
    }
    const workerSecret = readWorkerRuntimeSecret()
    if (!workerSecret) {
      return undefined
    }
    return createWorkerRuntimeBootstrapHttpHandler({
      secret: workerSecret,
      getRuntimeId: () => this.runtime.getRuntimeId(),
      mintPairingOffer: (args) => {
        const offer = this.createPairingOffer({
          address: args.address,
          name: args.name,
          scope: 'runtime',
          reach: 'this-computer',
          grants: [],
          freshDevice: true,
          offerTtlMs: WORKER_BOOTSTRAP_OFFER_TTL_MS
        })
        return offer.available
          ? {
              available: true,
              pairingUrl: offer.pairingUrl,
              endpoint: offer.endpoint,
              deviceId: offer.deviceId
            }
          : { available: false, reason: offer.reason, guidance: offer.guidance }
      }
    })
  }

  protected override createServerFirstWsUpgradeHandler(): WebSocketUpgradeHandler | undefined {
    const services = this.ensureServerFirstServices()
    if (!services) {
      return undefined
    }
    return (request, socket, head) =>
      services.clusterControlPlane.tunnelGateway.handleUpgrade(request, socket, head)
  }

  /** Why: test-only seam — runs one ownership check instead of waiting out the poll interval. */
  checkRuntimeMetadataOwnership(): Promise<void> {
    return this.metadataOwnershipWatch?.check() ?? Promise.resolve()
  }

  /** What a host's idle exit reads to know whether any client is still using this server. */
  readClientActivity(): RuntimeRpcClientActivity {
    return {
      // Passive watchers (keep-awake on a WSL host) must not hold the server and its distro up.
      openConnections: this.mobileSocketWiring?.idleBlockingConnectionCount ?? 0,
      requestsInFlight: this.clientRequestsInFlight,
      lastRequestAt: this.lastClientRequestAt
    }
  }

  /** Opens a committed update candidate to clients and lets them discover it. */
  openCommittedAdmission(): void {
    if (this.candidateFenced) {
      this.candidateFenced = false
      this.writeMetadata()
      this.watchMetadataOwnership()
    }
  }

  /** Refuses every later message undispatched; 4410 promises nothing unanswered ran, else 1012. */
  fenceForIdleStop(): void {
    this.idleStopFenced = true
    const clean = this.clientRequestsInFlight === 0
    this.mobileSocketWiring?.closeAllConnections(
      clean ? ORCAD_IDLE_STOP_CLOSE_CODE : 1012,
      clean ? ORCAD_IDLE_STOP_CLOSE_REASON : 'orcad stopping'
    )
  }

  async stop(): Promise<void> {
    // Fence new exposure and await pending rebind before snapshotting transports, or late wide listeners can leak into cleared arrays (STA-2370).
    this.stopping = true
    const pendingExposure = this.networkExposurePromise
    if (pendingExposure) {
      await pendingExposure.catch(() => {
        // Failed widening already logged/recovered; await only its transport-array mutations.
      })
    }
    const transports = this.activeTransports
    this.activeTransports = []
    this.transports = []
    this.metadataOwnershipWatch?.stop()
    this.metadataOwnershipWatch = null
    if (this.hostDescriptor) {
      publishHostDescriptor(this.runtime.getRuntimeId(), null)
    }
    this.mobileSocketWiring?.dispose()
    this.mobileSocketWiring = null
    this.clusterControlPlane?.stop()
    this.clusterControlPlane = null
    this.detachPairedServerRows?.()
    this.detachPairedServerRows = null
    this.detachRelayHostsChanges?.()
    this.detachRelayHostsChanges = null
    this.detachWebSocketWiring = null
    const stopResults = await Promise.allSettled(
      transports.map(async (transport) => transport.stop())
    )
    // Relay input is fenced before quit; direct auth may still update lastSeen while transports close.
    this.deviceRegistry?.flushPendingLastSeen()
    // Direct sockets have closed; relay sockets may still close later, so close() also records who is attached.
    this.clientConnectionLog?.close()
    this.clientConnectionLog = null
    const failedStop = stopResults.find((result) => result.status === 'rejected')
    if (failedStop?.status === 'rejected') {
      throw failedStop.reason
    }
    // Shared userData may describe another live runtime; do not erase its metadata.
  }
}
