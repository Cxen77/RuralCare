import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Image,
  ScrollView,
  Linking,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Trash2, X, Clock } from 'lucide-react-native';
import { Colors, Radii, Shadows, Spacing } from '../../constants/theme';
import { calculateDistanceKm, openDirections } from '../../services/location/locationUtils';

export interface EmergencyData {
  id: string;
  _id?: string;
  emergencyType: string;
  description?: string;
  imageUrl: string;
  latitude: number;
  longitude: number;
  address?: string;
  reporterName?: string;
  status: 'reported' | 'verified' | 'dispatched' | 'resolved';
  severity?: 'critical' | 'high' | 'moderate';
  assignedHospitalName?: string;
  ambulanceVehicle?: string;
  driverName?: string;
  driverPhone?: string;
  etaMinutes?: number;
  ambulanceStatus?: string;
  createdAt?: string;
  resolvedAt?: string;
  resolutionNotes?: string;
  timeline?: Array<{
    status: string;
    timestamp: string;
    note?: string;
    updatedBy?: string;
  }>;
}

interface Props {
  emergency: EmergencyData | null;
  onClose: () => void;
  onDelete?: (emergencyId: string) => Promise<void> | void;
  onShowRoute?: (emergency: EmergencyData) => void;
  isRouteActive?: boolean;
  userCoords?: { latitude: number; longitude: number } | null;
}

const STATUS_CONFIG = {
  reported: { label: 'Reported', color: '#00685F', bg: '#F0FDFA', icon: 'campaign' },
  verified: { label: 'Verified by Medic', color: '#B45309', bg: '#FFFBEB', icon: 'verified' },
  dispatched: { label: 'Ambulance En Route', color: '#0284C7', bg: '#F0F9FF', icon: 'directions-car' },
  resolved: { label: 'Resolved / Handled', color: '#16A34A', bg: '#F0FDF4', icon: 'check-circle' },
};

function formatEmergencyType(type: string): string {
  switch (type) {
    case 'road_accident': return 'Road Accident';
    case 'medical_emergency': return 'Medical Emergency';
    case 'fire': return 'Fire Incident';
    case 'natural_hazard': return 'Natural Hazard';
    default: return 'Emergency Incident';
  }
}

export const EmergencyDetailSheet: React.FC<Props> = ({ emergency, onClose, onDelete, onShowRoute, isRouteActive, userCoords }) => {
  const [deleting, setDeleting] = useState(false);

  if (!emergency) return null;

  const currentStatus = emergency.status || 'reported';
  const statusCfg = STATUS_CONFIG[currentStatus] || STATUS_CONFIG.reported;

  const distanceKm = userCoords
    ? calculateDistanceKm(userCoords.latitude, userCoords.longitude, emergency.latitude, emergency.longitude)
    : null;

  const handleCallDriver = () => {
    if (emergency.driverPhone) {
      Linking.openURL(`tel:${emergency.driverPhone.replace(/[^0-9+]/g, '')}`);
    }
  };

  const handleDirections = () => {
    openDirections(emergency.latitude, emergency.longitude);
  };

  const handleDelete = () => {
    const doDelete = async () => {
      try {
        setDeleting(true);
        if (onDelete) {
          await onDelete(emergency.id || emergency._id || '');
        }
        onClose();
      } catch (err: any) {
        Alert.alert('Error', err.message || 'Failed to delete emergency report.');
      } finally {
        setDeleting(false);
      }
    };

    if (Platform.OS === 'web') {
      const confirmed = window.confirm(
        'Are you sure you want to delete this live emergency report? It will be permanently removed from the Care Map.'
      );
      if (confirmed) {
        doDelete();
      }
    } else {
      Alert.alert(
        'Delete Live Report',
        'Are you sure you want to delete this emergency report? This will permanently remove the incident from the Care Map.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: doDelete },
        ]
      );
    }
  };

  return (
    <Modal visible={!!emergency} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheetCard}>
          {/* Top Grabber */}
          <View style={styles.grabber} />

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.statusInline}>
                <View style={[styles.statusDot, { backgroundColor: statusCfg.color }]} />
                <Text style={[styles.statusBadgeText, { color: statusCfg.color }]}>
                  {statusCfg.label}
                </Text>
              </View>
              {distanceKm !== null && (
                <Text style={styles.distLabel}>
                  • {distanceKm < 1 ? `${Math.round(distanceKm * 1000)} m away` : `${distanceKm} km away`}
                </Text>
              )}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              {onDelete && (
                <TouchableOpacity
                  onPress={handleDelete}
                  disabled={deleting}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityLabel="Delete emergency report"
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color="#64748B" />
                  ) : (
                    <Trash2 size={19} color="#64748B" strokeWidth={1.85} />
                  )}
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <X size={20} color={Colors.onSurface} strokeWidth={1.85} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {/* Live Photo Banner */}
            <View style={styles.photoWrap}>
              {/* eslint-disable-next-line @typescript-eslint/ban-ts-comment */}
              {/* @ts-ignore */}
              <Image source={{ uri: emergency.imageUrl }} style={styles.photo} />
              <View style={styles.photoOverlay}>
                <Text style={styles.incidentTypeTitle}>
                  {formatEmergencyType(emergency.emergencyType)}
                </Text>
                {emergency.reporterName && (
                  <Text style={styles.reporterSub}>Reported by {emergency.reporterName}</Text>
                )}
              </View>
            </View>

            {/* Address & Navigation Row */}
            <View style={styles.addressBox}>
              <View style={styles.addressIconWrap}>
                <MaterialIcons name="place" size={20} color="#DC2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.addressTitle}>{emergency.address || 'GPS Coordinate Lock'}</Text>
                <Text style={styles.coordsSub}>
                  {emergency.latitude.toFixed(5)}, {emergency.longitude.toFixed(5)}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {onShowRoute && (
                <TouchableOpacity
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 10,
                    borderRadius: Radii.sm,
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: Colors.outlineLight,
                  }}
                  onPress={() => onShowRoute(emergency)}
                  activeOpacity={0.75}
                >
                  <MaterialIcons name="route" size={16} color={Colors.primary} />
                  <Text style={{ fontSize: 13, fontWeight: '600', color: Colors.primary }}>
                    {isRouteActive ? 'Hide route' : 'Show route'}
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[styles.directionsBtn, { flex: 1, justifyContent: 'center', paddingVertical: 10 }]}
                onPress={() => {
                  handleDirections();
                  onClose();
                }}
                activeOpacity={0.8}
              >
                <MaterialIcons name="directions" size={16} color="#FFFFFF" />
                <Text style={styles.directionsBtnText}>Directions</Text>
              </TouchableOpacity>
            </View>

            {/* Incident Description */}
            {emergency.description ? (
              <View style={styles.infoCard}>
                <Text style={styles.cardLabel}>Incident Details</Text>
                <Text style={styles.descText}>{emergency.description}</Text>
              </View>
            ) : null}

            {/* Responding Ambulance & Hospital Card (If Dispatched) */}
            {emergency.assignedHospitalName || emergency.ambulanceVehicle ? (
              <View style={styles.dispatchCard}>
                <View style={styles.dispatchHead}>
                  <View style={styles.ambulanceIconWrap}>
                    <MaterialIcons name="emergency" size={18} color="#2563EB" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dispatchTitle}>Emergency Response Dispatched</Text>
                    <Text style={styles.dispatchHospital}>{emergency.assignedHospitalName}</Text>
                  </View>
                  {emergency.etaMinutes ? (
                    <View style={styles.etaPill}>
                      <Text style={styles.etaPillText}>ETA ~{emergency.etaMinutes}m</Text>
                    </View>
                  ) : null}
                </View>

                {emergency.ambulanceVehicle ? (
                  <View style={styles.vehicleRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.vehicleNum}>Ambulance: {emergency.ambulanceVehicle}</Text>
                      {emergency.driverName ? (
                        <Text style={styles.driverName}>Driver: {emergency.driverName}</Text>
                      ) : null}
                    </View>
                    {emergency.driverPhone ? (
                      <TouchableOpacity style={styles.callDriverBtn} onPress={handleCallDriver} activeOpacity={0.8}>
                        <MaterialIcons name="phone" size={16} color="#FFFFFF" />
                        <Text style={styles.callDriverBtnText}>Call Driver</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.pendingDispatchCard}>
                <Clock size={18} color="#64748B" strokeWidth={1.85} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingTitle}>Awaiting Hospital Dispatch</Text>
                  <Text style={styles.pendingSub}>
                    Nearby district trauma units and medical staff have been alerted via real-time network.
                  </Text>
                </View>
              </View>
            )}

            {/* Timeline Progress */}
            {emergency.timeline && emergency.timeline.length > 0 ? (
              <View style={styles.timelineCard}>
                <Text style={styles.cardLabel}>Incident Timeline</Text>
                <View style={styles.timelineList}>
                  {emergency.timeline.map((t, index) => (
                    <View key={index} style={styles.timelineItem}>
                      <View style={styles.timelineDot} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.timelineStatus}>
                          {t.status.charAt(0).toUpperCase() + t.status.slice(1).toLowerCase()} • {new Date(t.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                        {t.note ? <Text style={styles.timelineNote}>{t.note}</Text> : null}
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </ScrollView>

          {/* Footer */}
          <View style={styles.footer}>
            {onDelete && (
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={handleDelete}
                disabled={deleting}
                activeOpacity={0.85}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color="#64748B" />
                ) : (
                  <>
                    <Trash2 size={15} color="#64748B" strokeWidth={1.85} />
                    <Text style={styles.deleteBtnText}>Delete Report</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.8}>
              <Text style={styles.closeBtnText}>Close View</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    width: '100%',
    maxHeight: '88%',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    overflow: 'hidden',
    ...Shadows.lg,
  },
  grabber: {
    width: 44,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginTop: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  statusInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusBadgeText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  distLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: '#64748B',
  },
  scroll: {
    maxHeight: 560,
  },
  scrollContent: {
    padding: 20,
    gap: 16,
  },
  photoWrap: {
    width: '100%',
    height: 220,
    borderRadius: Radii.md,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    position: 'relative',
  },
  photo: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  photoOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  incidentTypeTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  reporterSub: {
    color: '#94A3B8',
    fontSize: 11.5,
    marginTop: 2,
    fontWeight: '500',
  },
  addressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: Radii.md,
    padding: 12,
  },
  addressIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F0FDFA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  coordsSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  directionsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#00685F',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radii.sm,
  },
  directionsBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  infoCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: Radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cardLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  descText: {
    fontSize: 13.5,
    color: '#1E293B',
    lineHeight: 19,
  },
  dispatchCard: {
    backgroundColor: '#EFF6FF',
    borderRadius: Radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    gap: 10,
  },
  dispatchHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  ambulanceIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#DBEAFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dispatchTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#1E40AF',
  },
  dispatchHospital: {
    fontSize: 12,
    color: '#3B82F6',
    fontWeight: '600',
  },
  etaPill: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
  },
  etaPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  vehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.sm,
    padding: 10,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  vehicleNum: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  driverName: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  callDriverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#2563EB',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.sm,
  },
  callDriverBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  pendingDispatchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.outlineLight,
  },
  pendingTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.onSurface,
  },
  pendingSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
    lineHeight: 17,
  },
  timelineCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.outlineLight,
  },
  timelineList: {
    gap: 10,
    marginTop: 6,
  },
  timelineItem: {
    flexDirection: 'row',
    gap: 10,
  },
  timelineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: Colors.primary,
    marginTop: 5,
  },
  timelineStatus: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.onSurface,
  },
  timelineNote: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 10,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 11,
    borderRadius: Radii.md,
  },
  deleteBtnText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '700',
  },
  closeBtn: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 12,
    borderRadius: Radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    color: '#475569',
    fontSize: 13,
    fontWeight: '700',
  },
});
