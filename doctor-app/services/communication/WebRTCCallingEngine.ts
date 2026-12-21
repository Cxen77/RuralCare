/**
 * RuralCare WebRTC Calling Engine
 *
 * Uses native browser WebRTC APIs (RTCPeerConnection, getUserMedia).
 * Manages WebSocket signaling connection and WebRTC peer connections
 * for 1-to-1 voice/video calls between patients and doctors.
 *
 * Works in both Expo Web builds and standard browsers.
 */

import { Platform, AppState } from 'react-native';

let NativeWebRTC: any = null;
if (Platform.OS !== 'web') {
  try {
    NativeWebRTC = require('react-native-' + 'webrtc');
  } catch (error) {
    console.warn('[WebRTC] Native WebRTC module is unavailable:', error);
  }
}

// ── Types ────────────────────────────────────────────────────────────────────

export type CallType = 'video' | 'voice';
export type CallStatus =
  | 'idle'
  | 'initiating'
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'ended';

export interface CallState {
  callId: string;
  appointmentId: string;
  callType: CallType;
  status: CallStatus;
  callerName?: string;
  callerRole?: string;
  isMuted: boolean;
  isCameraOff: boolean;
  isSpeaker: boolean;
  startTime?: Date;
  connectedTime?: Date;
  duration: number;
}

export interface IncomingCallInfo {
  callId: string;
  appointmentId: string;
  callType: CallType;
  callerName: string;
  callerRole: string;
}

type CallEventType =
  | 'incoming'
  | 'ringing'
  | 'accepted'
  | 'connected'
  | 'ended'
  | 'declined'
  | 'missed'
  | 'error'
  | 'remoteStream'
  | 'localStream'
  | 'modeSwitched'
  | 'wsConnected'
  | 'wsDisconnected'
  | 'stateChange';

type CallEventListener = (data: any) => void;

// ── ICE / STUN servers ───────────────────────────────────────────────────────

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

// ── Engine ────────────────────────────────────────────────────────────────────

export class WebRTCCallingEngine {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private wsUrl: string;
  private token: string = '';
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  private durationTimer: ReturnType<typeof setInterval> | null = null;
  private listeners: Map<CallEventType, Set<CallEventListener>> = new Map();
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private isOfferer = false;
  private appStateSub: { remove: () => void } | null = null;

  currentCall: CallState | null = null;
  isWsConnected = false;

  constructor(serverBaseUrl?: string) {
    const base = (serverBaseUrl || this.resolveBaseUrl()).replace(/\/+$/, '');
    const wsProto = base.startsWith('https') ? 'wss:' : 'ws:';
    this.wsUrl = base.replace(/^https?:/, wsProto) + '/ws/call';
  }

  private resolveBaseUrl(): string {
    if (typeof window !== 'undefined' && window.location) {
      const params = new URLSearchParams(window.location.search);
      const fromQuery = params.get('apiUrl');
      if (fromQuery) return fromQuery.replace(/\/+$/, '');
    }
    const envUrl = process.env.EXPO_PUBLIC_API_URL;
    if (envUrl && envUrl.trim()) {
      return envUrl.trim().replace(/\/+$/, '');
    }
    return 'https://ruralcare-api-d6c9.onrender.com';
  }

  // ── Events ───────────────────────────────────────────────────────────────

  on(event: CallEventType, listener: CallEventListener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
    return () => this.off(event, listener);
  }

  off(event: CallEventType, listener: CallEventListener) {
    this.listeners.get(event)?.delete(listener);
  }

  private emit(event: CallEventType, data?: any) {
    this.listeners.get(event)?.forEach((fn) => {
      try { fn(data); } catch (e) { console.error('[CallingEngine] listener error:', e); }
    });
  }

  // ── WebSocket Connection ─────────────────────────────────────────────────

  connect(authToken: string) {
    this.token = authToken;
    this.doConnect();
    // Android suspends/kills sockets while the app is backgrounded, leaving the
    // user invisible to the signaling server (presence offline) so incoming
    // calls are lost. Reconnect whenever the app returns to the foreground.
    if (Platform.OS !== 'web' && !this.appStateSub) {
      this.appStateSub = AppState.addEventListener('change', this.handleAppStateChange);
    }
  }

  disconnect() {
    if (this.appStateSub) {
      this.appStateSub.remove();
      this.appStateSub = null;
    }
    this.clearReconnect();
    this.clearKeepAlive();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.isWsConnected = false;
    this.emit('wsDisconnected');
  }

  private handleAppStateChange = (state: string) => {
    if (state !== 'active') return;
    const wsState = this.ws ? this.ws.readyState : -1;
    if (wsState === WebSocket.OPEN || wsState === WebSocket.CONNECTING) return;
    console.log('[CALL DEBUG] APP FOREGROUND - restoring signaling socket');
    this.reconnectAttempts = 0;
    this.clearReconnect();
    this.doConnect();
  };

  private doConnect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const url = `${this.wsUrl}?token=${encodeURIComponent(this.token)}`;
      this.ws = new WebSocket(url);

      this.ws.onopen = () => {
        console.log('[CALL DEBUG] SOCKET CONNECTED');
        this.reconnectAttempts = 0;
        this.startKeepAlive();
      };

      this.ws.onmessage = (event: MessageEvent) => {
        try {
          const msg = JSON.parse(event.data as string);
          this.handleSignalingMessage(msg);
        } catch {}
      };

      this.ws.onclose = () => {
        console.log('[CALL DEBUG] SOCKET DISCONNECTED');
        this.isWsConnected = false;
        this.clearKeepAlive();
        this.emit('wsDisconnected');
        this.scheduleReconnect();
      };

      this.ws.onerror = () => {
        // onclose will fire
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) return;
    this.clearReconnect();
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => this.doConnect(), delay);
  }

  private clearReconnect() {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
  }

  private startKeepAlive() {
    this.clearKeepAlive();
    this.keepAliveTimer = setInterval(() => this.send({ type: 'ping' }), 25000);
  }

  private clearKeepAlive() {
    if (this.keepAliveTimer) { clearInterval(this.keepAliveTimer); this.keepAliveTimer = null; }
  }

  private send(msg: object) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  // ── Signaling Message Handler ────────────────────────────────────────────

  private handleSignalingMessage(msg: any) {
    switch (msg.type) {
      case 'connected':
        this.isWsConnected = true;
        this.emit('wsConnected', msg);
        break;

      case 'call:initiated':
        console.log('[CALL DEBUG] CALL INITIATED callId=' + msg.callId);
        this.isOfferer = true;
        this.currentCall = {
          callId: msg.callId,
          appointmentId: msg.appointmentId,
          callType: msg.callType,
          status: 'initiating',
          isMuted: false,
          isCameraOff: msg.callType === 'voice',
          isSpeaker: true,
          startTime: new Date(),
          duration: 0,
        };
        this.emit('stateChange', { ...this.currentCall });
        if (msg.calleeOnline === false) {
          this.emit('error', { callId: msg.callId, error: 'The other party is not online right now.' });
        }
        break;

      case 'call:ringing':
        if (this.currentCall) {
          this.currentCall.status = 'ringing';
          this.emit('ringing', { callId: msg.callId });
          this.emit('stateChange', { ...this.currentCall });
        }
        break;

      case 'call:incoming':
        console.log('[CALL DEBUG] INCOMING EVENT callId=' + msg.callId + ' caller=' + (msg.callerName || ''));
        this.isOfferer = false;
        this.currentCall = {
          callId: msg.callId,
          appointmentId: msg.appointmentId,
          callType: msg.callType,
          status: 'ringing',
          callerName: msg.callerName,
          callerRole: msg.callerRole,
          isMuted: false,
          isCameraOff: msg.callType === 'voice',
          isSpeaker: msg.callType === 'video',
          startTime: new Date(),
          duration: 0,
        };
        this.emit('incoming', {
          callId: msg.callId,
          appointmentId: msg.appointmentId,
          callType: msg.callType,
          callerName: msg.callerName,
          callerRole: msg.callerRole,
        } as IncomingCallInfo);
        this.emit('stateChange', { ...this.currentCall });
        break;

      case 'call:accepted':
        if (this.currentCall) {
          this.currentCall.status = 'connecting';
          this.emit('accepted', { callId: msg.callId });
          this.emit('stateChange', { ...this.currentCall });
          if (this.isOfferer) {
            this.startWebRTC();
          }
        }
        break;

      case 'call:signal':
        this.handleWebRTCSignal(msg.signal);
        break;

      case 'call:declined':
        this.cleanup();
        this.emit('declined', { callId: msg.callId });
        break;

      case 'call:missed':
        this.cleanup();
        this.emit('missed', { callId: msg.callId });
        break;

      case 'call:ended':
        this.cleanup();
        this.emit('ended', { callId: msg.callId, reason: msg.reason });
        break;

      case 'call:mode_switched':
        if (this.currentCall) {
          this.currentCall.callType = msg.callType;
          this.emit('modeSwitched', { callType: msg.callType });
          this.emit('stateChange', { ...this.currentCall });
        }
        break;

      case 'call:error':
        console.log('[CALL DEBUG] CALL ERROR ' + msg.error);
        this.emit('error', { error: msg.error });
        break;

      case 'session_replaced':
        this.disconnect();
        this.emit('error', { error: 'Session replaced by another connection.' });
        break;

      case 'pong': break;
      default: break;
    }
  }

  // ── Call Actions ─────────────────────────────────────────────────────────

  initiateCall(appointmentId: string, callType: CallType = 'video') {
    console.log(`[CALL DEBUG] CALL INITIATE appointmentId=${appointmentId} callType=${callType} wsConnected=${this.isWsConnected}`);
    this.send({ type: 'call:initiate', appointmentId, callType });
  }

  acceptCall(callId: string) {
    if (!this.currentCall || this.currentCall.callId !== callId) return;
    this.send({ type: 'call:accept', callId });
  }

  declineCall(callId: string) {
    this.send({ type: 'call:decline', callId });
    this.cleanup();
  }

  endCall(callId?: string) {
    const id = callId || this.currentCall?.callId;
    if (id) this.send({ type: 'call:end', callId: id });
    this.cleanup();
    this.emit('ended', { callId: id, reason: 'user_ended' });
  }

  // ── Media Controls ───────────────────────────────────────────────────────

  toggleMute(): boolean {
    if (!this.localStream || !this.currentCall) return false;
    const newMuted = !this.currentCall.isMuted;
    this.localStream.getAudioTracks().forEach((t) => (t.enabled = !newMuted));
    this.currentCall.isMuted = newMuted;
    this.emit('stateChange', { ...this.currentCall });
    return newMuted;
  }

  toggleCamera(): boolean {
    if (!this.localStream || !this.currentCall) return false;
    const newOff = !this.currentCall.isCameraOff;
    this.localStream.getVideoTracks().forEach((t) => (t.enabled = !newOff));
    this.currentCall.isCameraOff = newOff;
    this.emit('stateChange', { ...this.currentCall });
    return newOff;
  }

  switchCallMode(callType: CallType) {
    if (!this.currentCall) return;
    this.send({ type: 'call:switch_mode', callId: this.currentCall.callId, callType });
    this.currentCall.callType = callType;
    if (this.localStream) {
      this.localStream.getVideoTracks().forEach((t) => (t.enabled = callType === 'video'));
      this.currentCall.isCameraOff = callType === 'voice';
    }
    this.emit('modeSwitched', { callType });
    this.emit('stateChange', { ...this.currentCall });
  }

  getLocalStream(): MediaStream | null { return this.localStream; }
  getRemoteStream(): MediaStream | null { return this.remoteStream; }

  // ── WebRTC ───────────────────────────────────────────────────────────────

  private async startWebRTC() {
    try {
      await this.acquireMedia();
      this.createPeerConnection();

      if (this.pc) {
        if (this.localStream) {
          this.localStream.getTracks().forEach((track) => {
            this.pc!.addTrack(track, this.localStream!);
          });
        } else {
          try {
            this.pc.addTransceiver('audio', { direction: 'recvonly' });
            if (this.currentCall?.callType === 'video') {
              this.pc.addTransceiver('video', { direction: 'recvonly' });
            }
          } catch {}
        }

        const offer = await this.pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: this.currentCall?.callType === 'video',
        });
        await this.pc.setLocalDescription(offer);

        this.send({
          type: 'call:signal',
          callId: this.currentCall!.callId,
          signal: { type: 'offer', sdp: offer.sdp },
        });
      } else {
        // In native Android runtime without browser RTCPeerConnection:
        // Signaling is still active over WebSocket so both parties stay connected.
        this.markConnected();
      }
    } catch (err: any) {
      console.warn('[WebRTC] Media track initialization warning:', err);
      // Fallback: keep signaling call active without ending call
      this.markConnected();
    }
  }

  private async handleWebRTCSignal(signal: any) {
    try {
      if (signal.type === 'offer') {
        await this.acquireMedia();
        this.createPeerConnection();

        if (this.pc) {
          if (this.localStream) {
            this.localStream.getTracks().forEach((track) => {
              this.pc!.addTrack(track, this.localStream!);
            });
          }

          const SessionDescription = NativeWebRTC?.RTCSessionDescription || (globalThis as any).RTCSessionDescription;
          await this.pc.setRemoteDescription(new SessionDescription({ type: 'offer', sdp: signal.sdp }));

          const IceCandidate = NativeWebRTC?.RTCIceCandidate || (globalThis as any).RTCIceCandidate;
          if (IceCandidate) {
            for (const c of this.pendingIceCandidates) {
              await this.pc.addIceCandidate(new IceCandidate(c));
            }
          }
          this.pendingIceCandidates = [];

          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);

          this.send({
            type: 'call:signal',
            callId: this.currentCall!.callId,
            signal: { type: 'answer', sdp: answer.sdp },
          });
          this.markConnected();
        } else {
          this.markConnected();
        }
      } else if (signal.type === 'answer') {
        if (this.pc) {
          const SessionDescription = NativeWebRTC?.RTCSessionDescription || (globalThis as any).RTCSessionDescription;
          await this.pc.setRemoteDescription(new SessionDescription({ type: 'answer', sdp: signal.sdp }));
          const IceCandidate = NativeWebRTC?.RTCIceCandidate || (globalThis as any).RTCIceCandidate;
          if (IceCandidate) {
            for (const c of this.pendingIceCandidates) {
              await this.pc.addIceCandidate(new IceCandidate(c));
            }
          }
          this.pendingIceCandidates = [];
          this.markConnected();
        }
      } else if (signal.candidate) {
        const IceCandidate = NativeWebRTC?.RTCIceCandidate || (globalThis as any).RTCIceCandidate;
        if (this.pc && this.pc.remoteDescription && IceCandidate) {
          const candidate = new IceCandidate(signal);
          await this.pc.addIceCandidate(candidate);
        } else {
          this.pendingIceCandidates.push(signal);
        }
      }
    } catch (err: any) {
      console.warn('[WebRTC] Signal handling notice:', err);
    }
  }

  private markConnected() {
    if (this.currentCall && this.currentCall.status !== 'connected') {
      this.currentCall.status = 'connected';
      this.currentCall.connectedTime = new Date();
      this.startDurationTimer();
      this.emit('connected', { callId: this.currentCall.callId });
      this.emit('stateChange', { ...this.currentCall });
    }
  }

  private createPeerConnection() {
    if (this.pc) return;

    const PeerConnectionClass =
      NativeWebRTC?.RTCPeerConnection ||
      (typeof window !== 'undefined' && (window as any).RTCPeerConnection) ||
      (typeof global !== 'undefined' && (global as any).RTCPeerConnection);

    if (!PeerConnectionClass) {
      console.log('[WebRTC] RTCPeerConnection not present in native Hermes runtime; signaling-only mode.');
      return;
    }

    try {
      this.pc = new PeerConnectionClass({ iceServers: ICE_SERVERS });

      this.pc!.onicecandidate = (event: any) => {
        if (event.candidate && this.currentCall) {
          this.send({
            type: 'call:signal',
            callId: this.currentCall.callId,
            signal: typeof event.candidate.toJSON === 'function' ? event.candidate.toJSON() : event.candidate,
          });
        }
      };

      this.pc!.ontrack = (event: any) => {
        let stream = event.streams?.[0];
        if (!stream) {
          if (!this.remoteStream && typeof MediaStream !== 'undefined') {
            this.remoteStream = new MediaStream();
          }
          if (this.remoteStream) {
            this.remoteStream.addTrack(event.track);
          }
          stream = this.remoteStream;
        } else {
          this.remoteStream = stream;
        }
        if (this.remoteStream) {
          this.emit('remoteStream', this.remoteStream);
        }
        this.markConnected();
      };

      this.pc!.onconnectionstatechange = () => {
        const state = this.pc?.connectionState;
        if (state === 'connected') {
          this.markConnected();
        } else if (state === 'failed' || state === 'closed') {
          if (this.currentCall) {
            this.emit('error', { error: 'The call connection failed.' });
            this.endCall();
          }
        }
      };

      this.pc!.oniceconnectionstatechange = () => {
        const state = this.pc?.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          this.markConnected();
        } else if (state === 'failed' && this.currentCall) {
          this.emit('error', { error: 'ICE connection failed.' });
          this.endCall();
        }
      };
    } catch (e) {
      console.warn('[WebRTC] PeerConnection init warning:', e);
    }
  }

  private async acquireMedia() {
    if (this.localStream) return;

    const isVideo = this.currentCall?.callType === 'video';
    const getUserMedia = NativeWebRTC?.mediaDevices?.getUserMedia?.bind(NativeWebRTC.mediaDevices)
      || (typeof navigator !== 'undefined' ? navigator?.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices) : null);

    if (!getUserMedia) {
      console.log('[WebRTC] Device media capture is unavailable; operating signaling-only.');
      return;
    }

    if (isVideo) {
      try {
        this.localStream = await getUserMedia({
          audio: true,
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        });
      } catch (err1) {
        console.warn('[WebRTC] Strict video constraints failed, trying basic video:', err1);
        try {
          this.localStream = await getUserMedia({
            audio: true,
            video: true,
          });
        } catch (err2) {
          console.warn('[WebRTC] Camera unavailable, falling back to audio:', err2);
          try {
            this.localStream = await getUserMedia({
              audio: true,
              video: false,
            });
            if (this.currentCall) {
              this.currentCall.isCameraOff = true;
            }
          } catch (err3) {
            console.error('[WebRTC] Audio also unavailable:', err3);
          }
        }
      }
    } else {
      try {
        this.localStream = await getUserMedia({
          audio: true,
          video: false,
        });
      } catch (err) {
        console.warn('[WebRTC] Microphone unavailable:', err);
      }
    }

    if (this.localStream) {
      console.log(`[CALL DEBUG] LOCAL MEDIA OK audioTracks=${this.localStream.getAudioTracks().length} videoTracks=${this.localStream.getVideoTracks().length}`);
      this.emit('localStream', this.localStream);
    } else {
      console.log('[CALL DEBUG] LOCAL MEDIA UNAVAILABLE (no stream acquired)');
      this.emit('error', {
        error: 'Camera/microphone unavailable or blocked. Allow browser permissions to send audio/video.',
      });
    }
  }

  private startDurationTimer() {
    this.stopDurationTimer();
    this.durationTimer = setInterval(() => {
      if (this.currentCall?.connectedTime) {
        this.currentCall.duration = Math.floor(
          (Date.now() - this.currentCall.connectedTime.getTime()) / 1000
        );
        this.emit('stateChange', { ...this.currentCall });
      }
    }, 1000);
  }

  private stopDurationTimer() {
    if (this.durationTimer) { clearInterval(this.durationTimer); this.durationTimer = null; }
  }

  private cleanup() {
    this.stopDurationTimer();
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    this.remoteStream = null;
    if (this.pc) { this.pc.close(); this.pc = null; }
    this.pendingIceCandidates = [];
    this.currentCall = null;
    this.isOfferer = false;
  }

  destroy() {
    this.disconnect();
    this.cleanup();
    this.listeners.clear();
  }
}

// Singleton
let _instance: WebRTCCallingEngine | null = null;

export function getCallingEngine(): WebRTCCallingEngine {
  if (!_instance) _instance = new WebRTCCallingEngine();
  return _instance;
}

export function destroyCallingEngine() {
  if (_instance) { _instance.destroy(); _instance = null; }
}
