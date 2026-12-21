/**
 * Patient Home Screen
 * Dashboard with live appointments, prescriptions, referrals, emergency SOS
 */

import React from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, TouchableOpacity } from 'react-native';
import {
  Ambulance,
  Stethoscope,
  Users,
  Pill,
  Building2,
  Calendar,
  Video,
  ChevronRight,
  Hospital,
} from 'lucide-react-native';
import { Colors, Radii, Shadows, Spacing } from '../../constants/theme';
import { useCarePlatform } from '../../context/CarePlatformContext';
import { Card, Chip, SectionHeader, Button } from '../../components/ui';

interface PatientHomeScreenProps {
  onNavigate: (tab: string) => void;
  onOpenSos: () => void;
}

export const PatientHomeScreen: React.FC<PatientHomeScreenProps> = ({ onNavigate, onOpenSos }) => {
  const { patient, appointments, prescriptions, referrals, isOnline, doctors, pharmacies, hospitals } = useCarePlatform();

  const activeAppointments = appointments.filter(a => ['confirmed', 'in_consultation'].includes(a.status));
  const pendingPrescriptions = prescriptions.filter(p => p.dispensingStatus === 'pending' || p.dispensingStatus === 'partial');
  const activeReferrals = referrals.filter(r => ['pending', 'accepted'].includes(r.status));

  const getDoctorName = (doctorId: string) => doctors.find(d => d.id === doctorId)?.name || 'Doctor';
  const getDoctorClinic = (doctorId: string) => doctors.find(d => d.id === doctorId)?.clinicName || 'Clinic';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* Emergency Banner */}
      <View style={styles.emergencyBanner}>
        <View style={styles.emergencyHeader}>
          <View style={styles.emergencyIconWrap}>
            <Ambulance size={20} color={Colors.error} strokeWidth={1.85} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.emergencyTitle}>Need Urgent Medical Help?</Text>
            <Text style={styles.emergencySub}>Immediate 24/7 priority routing to ambulance & nearest PHC</Text>
          </View>
        </View>
        <Button label="108 Emergency Assistance" icon="call" variant="danger" block onPress={onOpenSos} />
      </View>

      {/* Symptom Check CTA */}
      <Card radius={Radii.lg} elevation="none" style={{ borderWidth: 1, borderColor: Colors.outlineLight }}>
        <View style={styles.triageHeader}>
          <View style={styles.triageIcon}>
            <Stethoscope size={19} color={Colors.primary} strokeWidth={1.85} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.triageTitle}>Tell us what you're feeling</Text>
            <Text style={styles.triageSub}>Voice & Chat Symptom Check</Text>
          </View>
        </View>
        <Text style={styles.triageDesc}>
          Describe symptoms in Hindi, Bhojpuri, or English to get instant guidance and find nearby PHC doctors.
        </Text>
        <Button label="Check Symptoms" icon="mic" block onPress={() => onNavigate('triage')} />
      </Card>

      {/* Nearby Healthcare */}
      <SectionHeader title="Nearby Healthcare" actionLabel="View All" onAction={() => onNavigate('doctors')} />
      <View style={styles.categoryRow}>
        <Card onPress={() => onNavigate('doctors')} padding={0} radius={Radii.md} style={styles.categoryTile}>
          <View style={styles.categoryIconWrap}>
            <Users size={21} color={Colors.secondary} strokeWidth={1.75} />
          </View>
          <Text style={styles.categoryTitle}>Doctors</Text>
          <Text style={styles.categoryCount}>{doctors.filter(d => d.isAvailable).length} available</Text>
        </Card>
        <Card onPress={() => onNavigate('meds')} padding={0} radius={Radii.md} style={styles.categoryTile}>
          <View style={styles.categoryIconWrap}>
            <Pill size={21} color={Colors.secondary} strokeWidth={1.75} />
          </View>
          <Text style={styles.categoryTitle}>Pharmacies</Text>
          <Text style={styles.categoryCount}>{pharmacies.length} nearby</Text>
        </Card>
        <Card onPress={() => Alert.alert('Hospitals', `${hospitals.length} referral hospitals in the RuralCare network`)} padding={0} radius={Radii.md} style={styles.categoryTile}>
          <View style={styles.categoryIconWrap}>
            <Building2 size={21} color={Colors.secondary} strokeWidth={1.75} />
          </View>
          <Text style={styles.categoryTitle}>Hospitals</Text>
          <Text style={styles.categoryCount}>{hospitals.length} in network</Text>
        </Card>
      </View>

      {/* Live Appointments */}
      {activeAppointments.length > 0 && (
        <>
          <SectionHeader title="Upcoming Appointments" actionLabel="View All" onAction={() => onNavigate('doctors')} />
          {activeAppointments.map(appt => (
            <Card key={appt.id} onPress={() => onNavigate('doctors')} padding={12} radius={Radii.md} style={styles.apptCard}>
              <View style={styles.apptIconWrap}>
                {appt.status === 'in_consultation' ? (
                  <Video size={18} color={Colors.primary} strokeWidth={1.85} />
                ) : (
                  <Calendar size={18} color={Colors.secondary} strokeWidth={1.85} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.apptTitle}>{getDoctorName(appt.doctorId)}</Text>
                <Text style={styles.apptSub}>
                  {appt.status === 'in_consultation' ? 'In Consultation Now' : `${appt.date} at ${appt.time}`}
                </Text>
                <Text style={styles.apptMeta}>{getDoctorClinic(appt.doctorId)} • {appt.mode}</Text>
              </View>
              <Text
                style={[
                  styles.urgencyText,
                  appt.urgency === 'high'
                    ? styles.urgencyHighText
                    : appt.urgency === 'medium'
                    ? styles.urgencyMediumText
                    : styles.urgencyRoutineText,
                ]}
              >
                {appt.urgency}
              </Text>
            </Card>
          ))}
        </>
      )}

      {/* Pending Prescriptions */}
      {pendingPrescriptions.length > 0 && (
        <>
          <SectionHeader title="Prescriptions Ready" actionLabel="View All" onAction={() => onNavigate('meds')} />
          {pendingPrescriptions.map(rx => (
            <Card key={rx.id} onPress={() => onNavigate('meds')} padding={12} radius={Radii.md} style={styles.apptCard}>
              <View style={styles.apptIconWrap}>
                <Pill size={18} color={Colors.primary} strokeWidth={1.85} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.apptTitle}>{rx.items.length} medicine{rx.items.length > 1 ? 's' : ''} prescribed</Text>
                <Text style={styles.apptSub}>By {rx.doctorName} • {rx.diagnosis}</Text>
                <Text style={[styles.apptMeta, { color: Colors.primaryDark }]}>
                  {rx.dispensingStatus === 'pending' ? 'Ready for pharmacy pickup' : 'Partially dispensed'}
                </Text>
              </View>
              <ChevronRight size={18} color={Colors.outline} strokeWidth={1.75} />
            </Card>
          ))}
        </>
      )}

      {/* Active Referrals */}
      {activeReferrals.length > 0 && (
        <>
          <SectionHeader title="Hospital Referrals" />
          {activeReferrals.map(ref => (
            <Card key={ref.id} padding={12} radius={Radii.md} style={styles.apptCard}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Hospital size={16} color={Colors.secondary} strokeWidth={1.85} />
                  <Text style={styles.apptTitle}>Hospital Referral</Text>
                </View>
                <Text style={styles.apptSub}>{ref.reason}</Text>
                <Text style={[styles.apptMeta, { color: ref.status === 'accepted' ? Colors.tertiary : Colors.primary }]}>
                  {ref.status === 'accepted'
                    ? `Accepted • ${ref.assignedDepartment} • ${ref.assignedBed}`
                    : 'Waiting for hospital response...'}
                </Text>
                {ref.ambulanceDispatched && (
                  <Text style={[styles.apptMeta, { color: Colors.error }]}>
                    Ambulance dispatched • ETA: {ref.ambulanceEta}
                  </Text>
                )}
              </View>
            </Card>
          ))}
        </>
      )}

      {/* Helplines */}
      <Card padding={12} radius={Radii.md} bordered={false} elevation="none" style={{ backgroundColor: Colors.surfaceContainerLow }}>
        <Text style={styles.helplineHeading}>Direct Toll-Free Helplines</Text>
        <View style={styles.helplineRow}>
          <Chip
            label="108 Ambulance"
            icon="local-hospital"
            size="sm"
            tone="primary"
            onPress={onOpenSos}
            style={styles.helplineChip}
          />
          <Chip
            label="104 Health"
            icon="support-agent"
            size="sm"
            tone="primary"
            style={styles.helplineChip}
          />
          <Chip
            label="14416 MANAS"
            icon="psychology"
            size="sm"
            tone="navy"
            style={styles.helplineChip}
          />
        </View>
      </Card>
    </ScrollView>
  );
};


const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.surface },
  content: { padding: Spacing.md, gap: 16, paddingBottom: 24 },
  welcomeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  welcomeTitle: { fontSize: 21, fontWeight: '800', color: Colors.onSurface, letterSpacing: -0.3 },
  welcomeSub: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: Colors.tertiaryContainer, borderWidth: 1, borderColor: Colors.outlineLight, paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radii.full },
  statusPillOffline: { backgroundColor: Colors.surfaceContainerLow, borderColor: Colors.outlineLight },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.tertiary },
  statusDotOffline: { backgroundColor: Colors.outline },
  statusText: { fontSize: 11, fontWeight: '700', color: Colors.onTertiaryContainer },
  statusTextOffline: { color: Colors.onSurfaceVariant },
  emergencyBanner: { backgroundColor: Colors.surfaceContainerLowest, borderWidth: 1, borderColor: Colors.outlineLight, borderRadius: Radii.lg, padding: Spacing.md, gap: 12 },
  emergencyHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emergencyIconWrap: { width: 40, height: 40, borderRadius: Radii.sm, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA', alignItems: 'center', justifyContent: 'center' },
  emergencyTitle: { fontSize: 15, fontWeight: '700', color: Colors.secondary, letterSpacing: -0.2 },
  emergencySub: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 2, lineHeight: 16 },
  triageHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  triageIcon: { width: 40, height: 40, borderRadius: Radii.sm, backgroundColor: Colors.surfaceContainerLow, borderWidth: 1, borderColor: Colors.outlineLight, alignItems: 'center', justifyContent: 'center' },
  triageTitle: { fontSize: 15.5, fontWeight: '700', color: Colors.secondary, letterSpacing: -0.2 },
  triageSub: { fontSize: 11.5, fontWeight: '500', color: Colors.onSurfaceVariant },
  triageDesc: { fontSize: 12.5, color: Colors.onSurfaceVariant, lineHeight: 18, marginBottom: 12 },
  apptCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  apptIconWrap: { width: 38, height: 38, borderRadius: Radii.sm, backgroundColor: Colors.surfaceContainerLow, borderWidth: 1, borderColor: Colors.outlineLight, alignItems: 'center', justifyContent: 'center' },
  apptTitle: { fontSize: 14, fontWeight: '600', color: Colors.onSurface, letterSpacing: -0.1 },
  apptSub: { fontSize: 12, color: Colors.onSurfaceVariant, marginTop: 1 },
  apptMeta: { fontSize: 11, fontWeight: '500', marginTop: 2, color: Colors.onSurfaceVariant },
  urgencyText: { fontSize: 11, fontWeight: '600', textTransform: 'capitalize', letterSpacing: 0.1 },
  urgencyHighText: { color: Colors.error },
  urgencyMediumText: { color: '#B45309' },
  urgencyRoutineText: { color: '#64748B' },
  categoryRow: { flexDirection: 'row', gap: 10 },
  categoryTile: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 16, paddingHorizontal: 8, minHeight: 116, borderWidth: 1, borderColor: Colors.outlineLight, backgroundColor: Colors.surfaceContainerLowest },
  categoryIconWrap: { width: 42, height: 42, borderRadius: Radii.sm, backgroundColor: Colors.surfaceContainerLow, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  categoryTitle: { fontSize: 13, fontWeight: '600', color: Colors.secondary, letterSpacing: -0.1 },
  categoryCount: { fontSize: 11, color: Colors.onSurfaceVariant, marginTop: 2, textAlign: 'center' },
  helplineHeading: { fontSize: 11, fontWeight: '700', color: Colors.onSurfaceVariant, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
  helplineRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'nowrap', width: '100%' },
  helplineChip: { flex: 1, paddingHorizontal: 4, minWidth: 0 },
});
