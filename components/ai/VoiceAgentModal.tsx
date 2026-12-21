/**
 * VoiceAgentModal — Gemini Live-inspired animated voice assistant.
 *
 * Connects directly to the RuralCare AI Agent (`POST /api/ai/voice`) using
 * Sarvam AI STT (saarika:v2.5) + Bulbul TTS (bulbul:v2), so the voice agent has
 * full access to every tool the chatbot has (live hospital beds, nearby doctors,
 * pharmacies, routes, and triage).
 *
 * Includes graceful browser SpeechRecognition / speechSynthesis fallback on web
 * when the microphone or Sarvam server key is temporarily unavailable.
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Easing,
  Platform,
  ScrollView,
} from 'react-native';
import { Mic, MicOff, X, Volume2, RotateCcw } from 'lucide-react-native';
import { apiClient, API_BASE_URL, session } from '../../services/apiClient';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface VoiceTurnResult {
  transcript: string;
  reply: string;
  raw?: any;
  detectedLanguage?: string;
}

interface VoiceAgentModalProps {
  visible: boolean;
  onClose: () => void;
  conversationId?: string | null;
  location?: { latitude: number; longitude: number } | null;
  history?: Array<{ role: string; text: string }>;
  onTurnComplete?: (turn: VoiceTurnResult) => void;
  onConversationId?: (id: string) => void;
}

const LANG_OPTIONS = [
  { code: 'unknown', label: 'Auto' },
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी' },
];

const STATE_META: Record<VoiceState, { color: string; glow: string; ring: string; label: string }> = {
  idle: {
    color: '#0D9488',
    glow: 'rgba(13, 148, 136, 0.22)',
    ring: 'rgba(45, 212, 191, 0.28)',
    label: 'Tap mic to speak',
  },
  listening: {
    color: '#22D3EE',
    glow: 'rgba(34, 211, 238, 0.34)',
    ring: 'rgba(56, 189, 248, 0.45)',
    label: 'Listening… speak now',
  },
  thinking: {
    color: '#818CF8',
    glow: 'rgba(129, 140, 248, 0.32)',
    ring: 'rgba(167, 139, 250, 0.40)',
    label: 'Thinking…',
  },
  speaking: {
    color: '#34D399',
    glow: 'rgba(52, 211, 153, 0.34)',
    ring: 'rgba(56, 189, 248, 0.42)',
    label: 'Speaking…',
  },
};

const DIRECT_SARVAM_KEY = (process.env.EXPO_PUBLIC_SARVAM_API_KEY || '').trim();

async function sarvamDirectSTT(audioBlob: Blob, languageCode: string) {
  const fd = new FormData();
  fd.append('file', audioBlob, 'voice.webm');
  fd.append('model', 'saaras:v3');
  fd.append('language_code', languageCode || 'unknown');
  const res = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: { 'api-subscription-key': DIRECT_SARVAM_KEY },
    body: fd,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || `Sarvam STT failed (${res.status})`);
  return {
    transcript: (data?.transcript || '').trim(),
    languageCode: data?.language_code || (languageCode === 'hi-IN' ? 'hi-IN' : 'en-IN'),
  };
}

async function sarvamDirectTTS(text: string, languageCode: string) {
  const cleanText = String(text || '').replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!cleanText) return null;
  const targetLang = ['hi-IN', 'en-IN', 'bn-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN', 'gu-IN'].includes(languageCode)
    ? languageCode
    : 'en-IN';
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: {
      'api-subscription-key': DIRECT_SARVAM_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: cleanText,
      target_language_code: targetLang,
      speaker: 'shubh',
      model: 'bulbul:v3',
      pace: 1.0,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) return null;
  return Array.isArray(data?.audios) && data.audios.length > 0 ? data.audios[0] : null;
}

export const VoiceAgentModal: React.FC<VoiceAgentModalProps> = ({
  visible,
  onClose,
  conversationId,
  location,
  history = [],
  onTurnComplete,
  onConversationId,
}) => {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [languageCode, setLanguageCode] = useState<string>('unknown');
  const [transcript, setTranscript] = useState<string>('');
  const [replyText, setReplyText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Recording / playback refs
  const mediaRecorderRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const sarvamDisabledRef = useRef(false);
  const aliveRef = useRef(true);

  // Animations (Gemini Live breathing orb + ripple rings + waveform bars)
  const coreScale = useRef(new Animated.Value(1)).current;
  const ring1Scale = useRef(new Animated.Value(1)).current;
  const ring1Opacity = useRef(new Animated.Value(0.35)).current;
  const ring2Scale = useRef(new Animated.Value(1)).current;
  const ring2Opacity = useRef(new Animated.Value(0.2)).current;
  const barAnims = useRef([0, 1, 2, 3, 4].map(() => new Animated.Value(0.25))).current;

  const stopAllAudio = useCallback(() => {
    try {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current.src = '';
        audioPlayerRef.current = null;
      }
    } catch {}
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  }, []);

  const stopRecordingTracks = useCallback(() => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    } catch {}
    try {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    } catch {}
  }, []);

  useEffect(() => {
    aliveRef.current = visible;
    if (!visible) {
      stopAllAudio();
      stopRecordingTracks();
      setVoiceState('idle');
      setErrorMsg(null);
    } else {
      setErrorMsg(null);
      setVoiceState('idle');
    }
    return () => {
      stopAllAudio();
      stopRecordingTracks();
    };
  }, [visible, stopAllAudio, stopRecordingTracks]);

  // Drive orb breathing & ripple animations based on voiceState
  useEffect(() => {
    if (!visible) return;
    const isActive = voiceState === 'listening' || voiceState === 'speaking';
    const isThinking = voiceState === 'thinking';
    const useNative = Platform.OS !== 'web';

    const coreLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(coreScale, {
          toValue: isActive ? 1.14 : isThinking ? 1.08 : 1.04,
          duration: isActive ? 650 : isThinking ? 520 : 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: useNative,
        }),
        Animated.timing(coreScale, {
          toValue: isActive ? 0.94 : 0.97,
          duration: isActive ? 650 : isThinking ? 520 : 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: useNative,
        }),
      ])
    );

    const ring1Loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(ring1Scale, {
            toValue: isActive ? 1.55 : isThinking ? 1.32 : 1.18,
            duration: isActive ? 1200 : isThinking ? 900 : 2400,
            easing: Easing.out(Easing.ease),
            useNativeDriver: useNative,
          }),
          Animated.timing(ring1Scale, { toValue: 1, duration: 0, useNativeDriver: useNative }),
        ]),
        Animated.sequence([
          Animated.timing(ring1Opacity, {
            toValue: 0,
            duration: isActive ? 1200 : isThinking ? 900 : 2400,
            easing: Easing.out(Easing.ease),
            useNativeDriver: useNative,
          }),
          Animated.timing(ring1Opacity, {
            toValue: isActive ? 0.5 : 0.25,
            duration: 0,
            useNativeDriver: useNative,
          }),
        ]),
      ])
    );

    const ring2Loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.delay(isActive ? 420 : 750),
          Animated.timing(ring2Scale, {
            toValue: isActive ? 1.85 : isThinking ? 1.52 : 1.34,
            duration: isActive ? 1400 : isThinking ? 1050 : 2600,
            easing: Easing.out(Easing.ease),
            useNativeDriver: useNative,
          }),
          Animated.timing(ring2Scale, { toValue: 1, duration: 0, useNativeDriver: useNative }),
        ]),
        Animated.sequence([
          Animated.delay(isActive ? 420 : 750),
          Animated.timing(ring2Opacity, {
            toValue: 0,
            duration: isActive ? 1400 : isThinking ? 1050 : 2600,
            easing: Easing.out(Easing.ease),
            useNativeDriver: useNative,
          }),
          Animated.timing(ring2Opacity, {
            toValue: isActive ? 0.35 : 0.16,
            duration: 0,
            useNativeDriver: useNative,
          }),
        ]),
      ])
    );

    const barLoops = barAnims.map((anim, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 95),
          Animated.timing(anim, {
            toValue: isActive ? 0.95 - Math.abs(i - 2) * 0.12 : isThinking ? 0.55 : 0.22,
            duration: isActive ? 290 + i * 35 : isThinking ? 420 : 1200,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: useNative,
          }),
          Animated.timing(anim, {
            toValue: isActive ? 0.24 : 0.18,
            duration: isActive ? 290 + i * 35 : isThinking ? 420 : 1200,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: useNative,
          }),
        ])
      )
    );

    coreLoop.start();
    ring1Loop.start();
    ring2Loop.start();
    barLoops.forEach((l) => l.start());

    return () => {
      coreLoop.stop();
      ring1Loop.stop();
      ring2Loop.stop();
      barLoops.forEach((l) => l.stop());
    };
  }, [voiceState, visible, coreScale, ring1Scale, ring1Opacity, ring2Scale, ring2Opacity, barAnims]);

  const speakWithBrowserFallback = useCallback((text: string, lang: string) => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceState('idle');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(
        text
          .replace(/\|[-: ]+\|/g, ' ')
          .replace(/\|/g, ', ')
          .replace(/[*_`#>-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 480)
      );
      utter.lang = lang || 'en-IN';
      utter.rate = 1.0;
      utter.onend = () => {
        if (aliveRef.current) setVoiceState('idle');
      };
      utter.onerror = () => {
        if (aliveRef.current) setVoiceState('idle');
      };
      setVoiceState('speaking');
      window.speechSynthesis.speak(utter);
    } catch {
      setVoiceState('idle');
    }
  }, []);

  const playAudioReply = useCallback(
    (audioBase64: string | null | undefined, fallbackText: string, lang: string) => {
      if (Platform.OS === 'web' && audioBase64 && typeof Audio !== 'undefined') {
        try {
          const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
          audioPlayerRef.current = audio;
          setVoiceState('speaking');
          audio.onended = () => {
            if (aliveRef.current) setVoiceState('idle');
          };
          audio.onerror = () => {
            speakWithBrowserFallback(fallbackText, lang);
          };
          audio.play().catch(() => speakWithBrowserFallback(fallbackText, lang));
          return;
        } catch {}
      }
      speakWithBrowserFallback(fallbackText, lang);
    },
    [speakWithBrowserFallback]
  );

  const sendVoiceTurn = useCallback(
    async ({ audioBlob, directTranscript }: { audioBlob?: Blob; directTranscript?: string }) => {
      setVoiceState('thinking');
      setErrorMsg(null);
      try {
        const apiBase = apiClient.getActiveBaseUrl?.() || API_BASE_URL || 'https://ruralcare-api-d6c9.onrender.com';
        const token = session.getToken();
        const formData = new FormData();
        if (audioBlob) {
          formData.append('audio', audioBlob, 'voice.webm');
        }
        if (directTranscript) {
          formData.append('transcript', directTranscript);
        }
        formData.append('languageCode', languageCode);
        if (conversationId) formData.append('conversationId', conversationId);
        if (location) formData.append('location', JSON.stringify(location));
        if (history?.length) formData.append('history', JSON.stringify(history.slice(-8)));

        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch(`${apiBase}/api/ai/voice`, {
          method: 'POST',
          headers,
          body: formData,
        });
        const json = await res.json().catch(() => null);

        if (!res.ok || !json?.success) {
          if (res.status === 503 || json?.error?.code === 'SARVAM_NOT_CONFIGURED') {
            // Fall back directly to Sarvam AI APIs + Render /api/ai/chat (full live tools)
            let resolvedTranscript = directTranscript || '';
            let resolvedLang = languageCode === 'hi-IN' ? 'hi-IN' : 'en-IN';
            if (!resolvedTranscript && audioBlob && DIRECT_SARVAM_KEY) {
              const stt = await sarvamDirectSTT(audioBlob, languageCode);
              resolvedTranscript = stt.transcript;
              resolvedLang = stt.languageCode || resolvedLang;
            }
            if (!resolvedTranscript) {
              sarvamDisabledRef.current = true;
              throw new Error('Could not transcribe audio. Tap mic and try speaking again.');
            }
            const chatRes = await apiClient.aiChat({
              message: resolvedTranscript,
              conversationId: conversationId || undefined,
              location: location || undefined,
              history: history.slice(-8),
            });
            const reply = chatRes?.message || 'I am here to help.';
            if (chatRes?.conversationId && onConversationId) onConversationId(chatRes.conversationId);
            setTranscript(resolvedTranscript);
            setReplyText(reply);
            onTurnComplete?.({ transcript: resolvedTranscript, reply, raw: chatRes, detectedLanguage: resolvedLang });
            if (DIRECT_SARVAM_KEY) {
              const wavB64 = await sarvamDirectTTS(reply, resolvedLang).catch(() => null);
              if (wavB64) {
                playAudioReply(wavB64, reply, resolvedLang);
                return;
              }
            }
            speakWithBrowserFallback(reply, resolvedLang);
            return;
          }
          throw new Error(json?.error?.message || 'Voice processing failed. Please try again.');
        }

        const data = json.data;
        const finalTranscript = data.transcript || directTranscript || '';
        const finalReply = data.message || 'I am here to help.';
        const detectedLang = data.detectedLanguage || (languageCode === 'hi-IN' ? 'hi-IN' : 'en-IN');

        if (data.conversationId && onConversationId) {
          onConversationId(data.conversationId);
        }
        setTranscript(finalTranscript);
        setReplyText(finalReply);
        onTurnComplete?.({
          transcript: finalTranscript,
          reply: finalReply,
          raw: data,
          detectedLanguage: detectedLang,
        });
        playAudioReply(data.audioBase64, finalReply, detectedLang);
      } catch (err: any) {
        if (!aliveRef.current) return;
        setVoiceState('idle');
        setErrorMsg(err?.message || 'Could not reach the voice assistant.');
      }
    },
    [languageCode, conversationId, location, history, onTurnComplete, onConversationId, playAudioReply, speakWithBrowserFallback]
  );

  const startBrowserSpeechRecognition = useCallback(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      setErrorMsg('Voice recording requires a web browser microphone.');
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Microphone speech recognition is not supported on this browser.');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = languageCode === 'hi-IN' ? 'hi-IN' : 'en-IN';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;

      let finalText = '';
      setVoiceState('listening');
      setErrorMsg(null);
      setTranscript('');

      rec.onresult = (event: any) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalText += piece + ' ';
          else interim += piece;
        }
        setTranscript((finalText + interim).trim());
      };

      rec.onend = () => {
        recognitionRef.current = null;
        const cleaned = finalText.trim();
        if (cleaned) {
          sendVoiceTurn({ directTranscript: cleaned });
        } else if (aliveRef.current) {
          setVoiceState('idle');
        }
      };

      rec.onerror = () => {
        recognitionRef.current = null;
        if (aliveRef.current) {
          setVoiceState('idle');
          setErrorMsg('Could not hear you. Check microphone permission and try again.');
        }
      };

      rec.start();
    } catch {
      setVoiceState('idle');
      setErrorMsg('Could not start microphone.');
    }
  }, [languageCode, sendVoiceTurn]);

  const startListening = useCallback(async () => {
    stopAllAudio();
    setErrorMsg(null);

    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Voice capture is currently supported on web browser and Expo dev builds.');
      return;
    }

    // On web, prefer SpeechRecognition for LIVE real-time transcript + auto end-of-speech detection
    // (then send transcript to Render /api/ai/voice for AIService tools + Sarvam Bulbul v3 voice reply).
    const SpeechRec =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;
    if (SpeechRec) {
      startBrowserSpeechRecognition();
      return;
    }

    // Fallback to MediaRecorder -> Sarvam saaras:v3 STT (auto-stop after 8s so it never hangs)
    const hasMediaRecorder = typeof MediaRecorder !== 'undefined';
    if (!hasMediaRecorder) {
      setErrorMsg('Speech recognition is not supported on this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e: any) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        if (blob.size > 0 && aliveRef.current) {
          sendVoiceTurn({ audioBlob: blob });
        } else if (aliveRef.current) {
          setVoiceState('idle');
        }
      };

      setTranscript('');
      setVoiceState('listening');
      recorder.start();
      setTimeout(() => {
        if (mediaRecorderRef.current === recorder && recorder.state !== 'inactive') {
          try { recorder.stop(); } catch {}
        }
      }, 8000);
    } catch {
      setVoiceState('idle');
      setErrorMsg('Microphone permission denied or unavailable. Please allow mic access.');
    }
  }, [stopAllAudio, sendVoiceTurn, startBrowserSpeechRecognition]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { mediaRecorderRef.current.stop(); } catch {}
    }
  }, []);

  const handleMicPress = () => {
    if (voiceState === 'listening') {
      stopListening();
    } else if (voiceState === 'speaking') {
      stopAllAudio();
      setVoiceState('idle');
    } else if (voiceState === 'idle') {
      startListening();
    }
  };

  const meta = STATE_META[voiceState];

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        {/* Top Bar */}
        <View style={styles.topBar}>
          <View>
            <Text style={styles.topTitle}>RuralCare Voice</Text>
            <Text style={styles.topSub}>Powered by Sarvam AI</Text>
          </View>
          <View style={styles.langRow}>
            {LANG_OPTIONS.map((opt) => {
              const active = languageCode === opt.code;
              return (
                <TouchableOpacity
                  key={opt.code}
                  style={[styles.langBtn, active && styles.langBtnActive]}
                  onPress={() => setLanguageCode(opt.code)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.langText, active && styles.langTextActive]}>{opt.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Center Gemini Live-style Animated Orb */}
        <View style={styles.orbStage}>
          <TouchableOpacity activeOpacity={0.9} onPress={handleMicPress} style={styles.orbTouch}>
            <Animated.View
              style={[
                styles.ringOuter,
                {
                  borderColor: meta.ring,
                  backgroundColor: meta.glow,
                  transform: [{ scale: ring2Scale }],
                  opacity: ring2Opacity,
                },
              ]}
            />
            <Animated.View
              style={[
                styles.ringInner,
                {
                  borderColor: meta.color,
                  backgroundColor: meta.glow,
                  transform: [{ scale: ring1Scale }],
                  opacity: ring1Opacity,
                },
              ]}
            />
            <Animated.View
              style={[
                styles.orbCore,
                {
                  backgroundColor: meta.color,
                  transform: [{ scale: coreScale }],
                  shadowColor: meta.color,
                },
              ]}
            >
              <View style={styles.waveRow}>
                {barAnims.map((anim, i) => (
                  <Animated.View
                    key={i}
                    style={[
                      styles.waveBar,
                      { transform: [{ scaleY: anim }] },
                    ]}
                  />
                ))}
              </View>
            </Animated.View>
          </TouchableOpacity>

          <Text style={[styles.stateLabel, { color: meta.color }]}>{meta.label}</Text>

          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

          <ScrollView style={styles.captionScroll} contentContainerStyle={styles.captionContent} showsVerticalScrollIndicator={false}>
            {transcript ? (
              <Text style={styles.transcriptText}>“{transcript}”</Text>
            ) : (
              <Text style={styles.hintText}>
                Ask about hospital beds, available doctors, nearest clinics, medicines, or your symptoms.
              </Text>
            )}
            {replyText ? <Text style={styles.replyText}>{replyText}</Text> : null}
          </ScrollView>
        </View>

        {/* Bottom Controls */}
        <View style={styles.bottomControls}>
          <TouchableOpacity
            style={styles.secondaryControl}
            onPress={() => {
              stopAllAudio();
              setTranscript('');
              setReplyText('');
              setErrorMsg(null);
              setVoiceState('idle');
            }}
            activeOpacity={0.75}
            accessibilityLabel="Clear voice transcript"
          >
            <RotateCcw size={20} color="#CBD5E1" strokeWidth={1.85} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.micControl,
              voiceState === 'listening' && { backgroundColor: '#DC2626' },
              voiceState === 'speaking' && { backgroundColor: '#059669' },
              voiceState === 'thinking' && { backgroundColor: '#4F46E5' },
            ]}
            onPress={handleMicPress}
            activeOpacity={0.85}
            accessibilityLabel={voiceState === 'listening' ? 'Stop listening' : 'Start speaking'}
          >
            {voiceState === 'listening' ? (
              <MicOff size={28} color="#FFFFFF" strokeWidth={2} />
            ) : voiceState === 'speaking' ? (
              <Volume2 size={28} color="#FFFFFF" strokeWidth={2} />
            ) : (
              <Mic size={28} color="#FFFFFF" strokeWidth={2} />
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.closeControl}
            onPress={() => {
              stopAllAudio();
              stopRecordingTracks();
              onClose();
            }}
            activeOpacity={0.75}
            accessibilityLabel="Close voice mode"
          >
            <X size={22} color="#FFFFFF" strokeWidth={2} />
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#070B12',
    paddingTop: Platform.OS === 'ios' ? 54 : 32,
    paddingBottom: Platform.OS === 'ios' ? 38 : 26,
    paddingHorizontal: 22,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#F8FAFC',
    letterSpacing: -0.2,
  },
  topSub: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  langRow: {
    flexDirection: 'row',
    gap: 6,
  },
  langBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  langBtnActive: {
    backgroundColor: 'rgba(45, 212, 191, 0.2)',
  },
  langText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#94A3B8',
  },
  langTextActive: {
    color: '#5EEAD4',
    fontWeight: '600',
  },
  orbStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 20,
  },
  orbTouch: {
    width: 240,
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringOuter: {
    position: 'absolute',
    width: 148,
    height: 148,
    borderRadius: 74,
    borderWidth: 1.5,
  },
  ringInner: {
    position: 'absolute',
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 1.5,
  },
  orbCore: {
    width: 116,
    height: 116,
    borderRadius: 58,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 32,
    elevation: 16,
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 46,
  },
  waveBar: {
    width: 5,
    height: 40,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  stateLabel: {
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.2,
    marginTop: 12,
  },
  errorText: {
    fontSize: 12.5,
    color: '#FCA5A5',
    textAlign: 'center',
    marginTop: 10,
    maxWidth: 300,
  },
  captionScroll: {
    maxHeight: 190,
    width: '100%',
    marginTop: 20,
  },
  captionContent: {
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 10,
  },
  transcriptText: {
    fontSize: 15,
    fontWeight: '500',
    color: '#CBD5E1',
    textAlign: 'center',
    lineHeight: 22,
  },
  replyText: {
    fontSize: 16,
    fontWeight: '400',
    color: '#F8FAFC',
    textAlign: 'center',
    lineHeight: 24,
  },
  hintText: {
    fontSize: 13.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 290,
  },
  bottomControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    paddingTop: 12,
  },
  secondaryControl: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micControl: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#0D9488',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeControl: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
