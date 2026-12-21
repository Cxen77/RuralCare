/**
 * IncomingCallModal – Full-screen incoming call notification.
 *
 * Shows caller info, animated pulse, and accept/decline buttons.
 * WhatsApp-style dark UI with green accept / red decline buttons.
 */

import React, { useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, Modal, TouchableOpacity, Animated, Easing, Vibration, Platform,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { IncomingCallInfo, CallType } from '../../services/communication/WebRTCCallingEngine';

interface IncomingCallModalProps {
  visible: boolean;
  callInfo: IncomingCallInfo | null;
  onAccept: () => void;
  onDecline: () => void;
}

export const IncomingCallModal: React.FC<IncomingCallModalProps> = ({
  visible, callInfo, onAccept, onDecline,
}) => {
  const slideUpAnim = useRef(new Animated.Value(40)).current;
  const ring1Scale = useRef(new Animated.Value(1)).current;
  const ring1Opacity = useRef(new Animated.Value(0.55)).current;
  const ring2Scale = useRef(new Animated.Value(1)).current;
  const ring2Opacity = useRef(new Animated.Value(0.35)).current;
  const avatarScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const useNative = Platform.OS !== 'web';
    if (visible) {
      Animated.spring(slideUpAnim, { toValue: 0, useNativeDriver: useNative, tension: 60, friction: 10 }).start();

      const r1 = Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(ring1Scale, { toValue: 1.75, duration: 1500, easing: Easing.out(Easing.ease), useNativeDriver: useNative }),
            Animated.timing(ring1Scale, { toValue: 1, duration: 0, useNativeDriver: useNative }),
          ]),
          Animated.sequence([
            Animated.timing(ring1Opacity, { toValue: 0, duration: 1500, easing: Easing.out(Easing.ease), useNativeDriver: useNative }),
            Animated.timing(ring1Opacity, { toValue: 0.55, duration: 0, useNativeDriver: useNative }),
          ]),
        ])
      );
      const r2 = Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.delay(550),
            Animated.timing(ring2Scale, { toValue: 2.05, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: useNative }),
            Animated.timing(ring2Scale, { toValue: 1, duration: 0, useNativeDriver: useNative }),
          ]),
          Animated.sequence([
            Animated.delay(550),
            Animated.timing(ring2Opacity, { toValue: 0, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: useNative }),
            Animated.timing(ring2Opacity, { toValue: 0.35, duration: 0, useNativeDriver: useNative }),
          ]),
        ])
      );
      const av = Animated.loop(
        Animated.sequence([
          Animated.timing(avatarScale, { toValue: 1.07, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: useNative }),
          Animated.timing(avatarScale, { toValue: 0.97, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: useNative }),
        ])
      );
      r1.start();
      r2.start();
      av.start();

      if (Platform.OS !== 'web') {
        Vibration.vibrate([0, 500, 200, 500], true);
      }

      return () => {
        r1.stop();
        r2.stop();
        av.stop();
        if (Platform.OS !== 'web') Vibration.cancel();
      };
    } else {
      slideUpAnim.setValue(40);
    }
  }, [visible, slideUpAnim, ring1Scale, ring1Opacity, ring2Scale, ring2Opacity, avatarScale]);

  if (!callInfo) return null;

  const isVideo = callInfo.callType === 'video';
  const callerInitial = (callInfo.callerName || '?').charAt(0).toUpperCase();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDecline} statusBarTranslucent>
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Top label */}
          <View style={styles.topLabel}>
            <MaterialIcons name={isVideo ? 'videocam' : 'call'} size={16} color="#34D399" />
            <Text style={styles.topLabelText}>
              Incoming {isVideo ? 'Video' : 'Voice'} Call
            </Text>
          </View>

          {/* Caller info with pulsing rings */}
          <View style={styles.callerSection}>
            <Animated.View
              style={[
                styles.pulseRing,
                { transform: [{ scale: ring2Scale }], opacity: ring2Opacity },
              ]}
            />
            <Animated.View
              style={[
                styles.pulseRing,
                { transform: [{ scale: ring1Scale }], opacity: ring1Opacity },
              ]}
            />
            <Animated.View style={[styles.avatar, { transform: [{ scale: avatarScale }] }]}>
              <Text style={styles.avatarText}>{callerInitial}</Text>
            </Animated.View>
          </View>

          <Text style={styles.callerName}>{callInfo.callerName}</Text>
          <Text style={styles.callerRole}>
            {callInfo.callerRole === 'DOCTOR' ? 'Doctor' : 'Patient'}
          </Text>

          {/* Action buttons */}
          <Animated.View style={[styles.actions, { transform: [{ translateY: slideUpAnim }] }]}>
            {/* Decline */}
            <TouchableOpacity style={styles.declineBtn} onPress={onDecline} activeOpacity={0.7}>
              <View style={styles.declineBtnInner}>
                <MaterialIcons name="call-end" size={30} color="#FFF" />
              </View>
              <Text style={styles.actionLabel}>Decline</Text>
            </TouchableOpacity>

            {/* Accept */}
            <TouchableOpacity style={styles.acceptBtn} onPress={onAccept} activeOpacity={0.7}>
              <View style={styles.acceptBtnInner}>
                <MaterialIcons name={isVideo ? 'videocam' : 'call'} size={30} color="#FFF" />
              </View>
              <Text style={styles.actionLabel}>Accept</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    width: '85%',
    maxWidth: 360,
    backgroundColor: '#1E293B',
    borderRadius: 24,
    paddingVertical: 36,
    paddingHorizontal: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },

  topLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 28,
  },
  topLabelText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#34D399',
  },

  callerSection: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 12,
  },
  avatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#087F8C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 2,
    borderColor: '#34D399',
    backgroundColor: 'rgba(52, 211, 153, 0.14)',
  },
  avatarText: {
    fontSize: 36,
    fontWeight: '700',
    color: '#FFF',
  },

  callerName: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFF',
    marginTop: 4,
  },
  callerRole: {
    fontSize: 14,
    color: '#94A3B8',
    marginTop: 4,
    marginBottom: 32,
  },

  actions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 48,
    width: '100%',
  },
  declineBtn: {
    alignItems: 'center',
    gap: 8,
  },
  declineBtnInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  acceptBtn: {
    alignItems: 'center',
    gap: 8,
  },
  acceptBtnInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  actionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
  },
});
