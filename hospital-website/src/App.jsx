import { useState, useEffect, useMemo } from 'react';
import { api, usePoll, API_BASE } from './api.js';
import { io } from 'socket.io-client';
import HospitalLocationPickerModal from './components/HospitalLocationPickerModal.jsx';

const URGENCY = {
  emergency: { chip: 'chip-slate', label: 'Emergency Trauma' },
  high: { chip: 'chip-slate', label: 'Emergency Trauma' },
  priority: { chip: 'chip-amber', label: 'Priority Referral' },
  medium: { chip: 'chip-amber', label: 'Priority Referral' },
  routine: { chip: 'chip-teal', label: 'Routine Triage' },
};

const DEFAULT_BLOOD_GROUPS = ['A+', 'B+', 'O+', 'AB+', 'A-', 'B-', 'O-', 'AB-'];

export default function App({ user, onLogout }) {
  const [activeNav, setActiveNav] = useState('dashboard'); // 'dashboard', 'referrals', 'beds', 'emergency', 'departments', 'profile'
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [toastMsg, setToastMsg] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [referralFilter, setReferralFilter] = useState('all'); // 'all', 'pending', 'accepted', 'emergency', 'rejected'
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [hospitalLocation, setHospitalLocation] = useState({ latitude: null, longitude: null, address: '' });

  // Community Emergency Incident States
  const [communityIncidents, setCommunityIncidents] = useState([]);
  const [urgentCommunityAlert, setUrgentCommunityAlert] = useState(null);

  // Modal States
  const [showAddAmbulanceModal, setShowAddAmbulanceModal] = useState(false);
  const [showEditAmbulanceModal, setShowEditAmbulanceModal] = useState(null); // ambulance object
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [selectedAmbulanceForDispatch, setSelectedAmbulanceForDispatch] = useState('');
  const [showAcceptReferralModal, setShowAcceptReferralModal] = useState(null); // referral object

  // Form States
  const [newVehicleNumber, setNewVehicleNumber] = useState('');
  const [newDriverName, setNewDriverName] = useState('');
  const [newDriverPhone, setNewDriverPhone] = useState('');

  const [editDriverName, setEditDriverName] = useState('');
  const [editDriverPhone, setEditDriverPhone] = useState('');
  const [editVehicleNumber, setEditVehicleNumber] = useState('');

  const [dispatchPatientName, setDispatchPatientName] = useState('');
  const [dispatchPickup, setDispatchPickup] = useState('');
  const [dispatchUrgency, setDispatchUrgency] = useState('emergency');
  const [dispatchNotes, setDispatchNotes] = useState('');

  const [assignedBedInput, setAssignedBedInput] = useState('');
  const [assignedDeptInput, setAssignedDeptInput] = useState('');
  const [referralResponseNotes, setReferralResponseNotes] = useState('');

  const [newDepartmentName, setNewDepartmentName] = useState('');
  const [newDiagnosticName, setNewDiagnosticName] = useState('');

  // Profile Form State
  const [profileForm, setProfileForm] = useState({
    name: '',
    type: '',
    address: '',
    phone: '',
    emergencyHelpline: '',
    nodalOfficer: '',
    operatingHours: '',
    acceptingEmergency: true,
  });

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  // Poll backend for real operational data
  const hospitals = usePoll(() => api.get('/hospitals'), 5000);
  const referrals = usePoll(() => api.get('/referrals'), 3500);
  const ambulances = usePoll(() => api.get('/ambulances'), 4500);

  // Authenticated hospital record from MongoDB
  const hospital = useMemo(() => {
    const list = hospitals.data || [];
    if (!list.length) return null;
    return list.find((h) => h.id === user?.hospitalId) || list[0];
  }, [hospitals.data, user?.hospitalId]);

  // Sync profile form when hospital loads
  useEffect(() => {
    if (hospital) {
      setHospitalLocation({
        latitude: hospital.latitude ?? null,
        longitude: hospital.longitude ?? null,
        address: hospital.address || '',
      });
      setProfileForm({
        name: hospital.name || '',
        type: hospital.type || 'Community Health Center (CHC)',
        address: hospital.address || '',
        phone: hospital.phone || '',
        emergencyHelpline: hospital.emergencyHelpline || hospital.phone || '108',
        nodalOfficer: hospital.nodalOfficer || '',
        operatingHours: hospital.operatingHours || '24x7 Emergency & Inpatient Services',
        acceptingEmergency: hospital.acceptingEmergency !== false,
      });
    }
  }, [hospital]);

  // Real-time Community Emergency Socket.IO
  useEffect(() => {
    api.get('/emergencies').then((data) => {
      if (Array.isArray(data)) setCommunityIncidents(data);
    }).catch(() => {});

    const socket = io(API_BASE, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => {
      socket.emit('join', { role: 'hospital', hospitalId: user?.hospitalId || 'hosp-601' });
    });

    socket.on('emergency:created', (newInc) => {
      setCommunityIncidents((prev) => [newInc, ...prev.filter((i) => (i.id || i._id) !== (newInc.id || newInc._id))]);
      setUrgentCommunityAlert(newInc);
    });

    socket.on('emergency:alert', (payload) => {
      if (payload?.emergency) {
        setCommunityIncidents((prev) => [payload.emergency, ...prev.filter((i) => (i.id || i._id) !== (payload.emergency.id || payload.emergency._id))]);
        setUrgentCommunityAlert(payload.emergency);
      }
    });

    socket.on('emergency:updated', (updated) => {
      setCommunityIncidents((prev) => prev.map((i) => ((i.id || i._id) === (updated.id || updated._id) ? updated : i)));
    });

    socket.on('emergency:deleted', (payload) => {
      const targetId = payload?.id || payload?.emergencyId;
      if (targetId) {
        setCommunityIncidents((prev) => prev.filter((i) => (i.id || i._id) !== targetId));
        setUrgentCommunityAlert((prev) => ((prev && (prev.id || prev._id) === targetId) ? null : prev));
      }
    });

    return () => socket.disconnect();
  }, [user?.hospitalId]);

  const handleDispatchToIncident = async (incident) => {
    try {
      const available = (ambulances.data || []).find((a) => a.status === 'available');
      const vehicle = available ? available.vehicle : 'UP-53-AMB-108';
      const driver = available ? available.driver : 'Assigned Pilot';
      const phone = available ? available.driverPhone : '+91 94150 12345';

      const incId = incident.id || incident._id;
      await api.post(`/emergencies/${incId}/dispatch`, {
        hospitalId: hospital.id,
        hospitalName: hospital.name,
        ambulanceId: available ? available.id : null,
        vehicleNumber: vehicle,
        driverName: driver,
        driverPhone: phone,
        etaMinutes: 10,
      });

      showToast(`Ambulance ${vehicle} dispatched to incident at ${incident.address}`);
      api.get('/emergencies').then((data) => {
        if (Array.isArray(data)) setCommunityIncidents(data);
      });
    } catch (err) {
      showToast(err.message || 'Failed to dispatch to incident');
    }
  };

  const handleResolveIncident = async (incident) => {
    try {
      const incId = incident.id || incident._id;
      await api.post(`/emergencies/${incId}/resolve`, {
        resolutionNotes: 'Patient safely transported to hospital emergency ward and stabilized.',
      });
      showToast('Community emergency marked as resolved.');
      api.get('/emergencies').then((data) => {
        if (Array.isArray(data)) setCommunityIncidents(data);
      });
    } catch (err) {
      showToast(err.message || 'Failed to resolve incident');
    }
  };

  const handleDeleteIncident = async (incident) => {
    const incId = incident.id || incident._id;
    if (!incId) return;
    if (!window.confirm('Are you sure you want to permanently delete this live emergency report from the Care Map?')) {
      return;
    }
    try {
      await api.delete(`/emergencies/${incId}`);
      setCommunityIncidents((prev) => prev.filter((i) => (i.id || i._id) !== incId));
      showToast('Live emergency report deleted.');
    } catch (err) {
      showToast(err.message || 'Failed to delete emergency report');
    }
  };

  const referralList = referrals.data || [];
  const pendingReferrals = referralList.filter((r) => r.status === 'pending');
  const acceptedReferrals = referralList.filter((r) => r.status === 'accepted');

  // Filter fleet vehicles for this hospital
  const ambulanceList = useMemo(() => {
    const all = ambulances.data || [];
    if (!hospital) return all;
    return all.filter((a) => !a.hospitalId || a.hospitalId === hospital.id);
  }, [ambulances.data, hospital]);

  const availableAmbulances = ambulanceList.filter((a) => a.status === 'available');
  const dispatchedAmbulances = ambulanceList.filter((a) =>
    ['dispatched', 'en_route', 'arrived', 'transporting', 'at_hospital'].includes(a.status)
  );

  // ── Adjust Bed Capacity (Persists to MongoDB) ──────────────────────────────
  const handleAdjustBed = async (type, delta) => {
    if (!hospital) return;
    const current = hospital.beds?.[type] ?? 0;
    const nextVal = Math.max(0, current + delta);
    const updatedBeds = { ...(hospital.beds || {}), [type]: nextVal };
    try {
      await api.patch(`/hospitals/${hospital.id}`, { beds: updatedBeds });
      showToast(`Updated ${type.toUpperCase()} beds: ${nextVal} available`);
      hospitals.reload?.();
    } catch (err) {
      showToast(`Error updating bed capacity: ${err.message || 'Failed'}`);
    }
  };

  // Set Exact Bed Capacity
  const handleSetExactBed = async (type, val) => {
    if (!hospital) return;
    const num = Math.max(0, parseInt(val, 10) || 0);
    const updatedBeds = { ...(hospital.beds || {}), [type]: num };
    try {
      await api.patch(`/hospitals/${hospital.id}`, { beds: updatedBeds });
      showToast(`Set ${type.toUpperCase()} capacity to ${num} beds`);
      hospitals.reload?.();
    } catch (err) {
      showToast(`Error: ${err.message || 'Failed to update'}`);
    }
  };

  // ── Adjust Blood Bank Reserves (Persists to MongoDB) ────────────────────────
  const handleAdjustBlood = async (group, delta) => {
    if (!hospital) return;
    const current = hospital.blood?.[group] ?? 0;
    const nextVal = Math.max(0, current + delta);
    const updatedBlood = { ...(hospital.blood || {}), [group]: nextVal };
    try {
      await api.patch(`/hospitals/${hospital.id}`, { blood: updatedBlood });
      showToast(`Updated ${group} stock: ${nextVal} units in blood bank`);
      hospitals.reload?.();
    } catch (err) {
      showToast(`Blood bank update error: ${err.message || 'Failed'}`);
    }
  };

  // ── Add/Remove Diagnostics (Persists to MongoDB) ───────────────────────────
  const handleAddDiagnostic = async () => {
    if (!newDiagnosticName.trim() || !hospital) return;
    const name = newDiagnosticName.trim();
    const existing = hospital.diagnostics || [];
    if (existing.includes(name)) {
      showToast('Diagnostic service already listed.');
      return;
    }
    const updated = [...existing, name];
    try {
      await api.patch(`/hospitals/${hospital.id}`, { diagnostics: updated });
      setNewDiagnosticName('');
      showToast(`Added diagnostic: ${name}`);
      hospitals.reload?.();
    } catch (err) {
      showToast(`Error adding diagnostic: ${err.message}`);
    }
  };

  const handleRemoveDiagnostic = async (name) => {
    if (!hospital) return;
    const updated = (hospital.diagnostics || []).filter((d) => d !== name);
    try {
      await api.patch(`/hospitals/${hospital.id}`, { diagnostics: updated });
      showToast(`Removed diagnostic: ${name}`);
      hospitals.reload?.();
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  };

  // ── Add/Remove Clinical Departments (Persists to MongoDB) ─────────────────
  const handleAddDepartment = async () => {
    if (!newDepartmentName.trim() || !hospital) return;
    const name = newDepartmentName.trim();
    const existing = hospital.departments || [];
    if (existing.includes(name)) {
      showToast('Department already listed.');
      return;
    }
    const updated = [...existing, name];
    try {
      await api.patch(`/hospitals/${hospital.id}`, { departments: updated });
      setNewDepartmentName('');
      showToast(`Added department: ${name}`);
      hospitals.reload?.();
    } catch (err) {
      showToast(`Error adding department: ${err.message}`);
    }
  };

  const handleRemoveDepartment = async (name) => {
    if (!hospital) return;
    const updated = (hospital.departments || []).filter((d) => d !== name);
    try {
      await api.patch(`/hospitals/${hospital.id}`, { departments: updated });
      showToast(`Removed department: ${name}`);
      hospitals.reload?.();
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  };

  // ── Save Hospital Profile Changes (Persists to MongoDB) ───────────────────
  const handleSaveProfile = async (e) => {
    if (e) e.preventDefault();
    if (!hospital) return;
    try {
      await api.patch(`/hospitals/${hospital.id}`, {
        name: profileForm.name.trim(),
        type: profileForm.type.trim(),
        address: profileForm.address.trim(),
        phone: profileForm.phone.trim(),
        emergencyHelpline: profileForm.emergencyHelpline.trim(),
        nodalOfficer: profileForm.nodalOfficer.trim(),
        operatingHours: profileForm.operatingHours.trim(),
        acceptingEmergency: profileForm.acceptingEmergency,
      });
      showToast('Hospital profile updated successfully in database.');
      hospitals.reload?.();
    } catch (err) {
      showToast(`Failed to update profile: ${err.message || 'Error'}`);
    }
  };

  // ── Toggle Emergency Acceptance Status (Instant Persistence) ─────────────
  const handleToggleEmergencyAcceptance = async () => {
    if (!hospital) return;
    const nextVal = !profileForm.acceptingEmergency;
    setProfileForm((prev) => ({ ...prev, acceptingEmergency: nextVal }));
    try {
      await api.patch(`/hospitals/${hospital.id}`, { acceptingEmergency: nextVal });
      showToast(
        nextVal
          ? '🟢 24×7 Emergency Care Active: Now accepting trauma & emergency cases'
          : '🔴 Emergency Divert Active: Facility marked at emergency capacity'
      );
      hospitals.reload?.();
    } catch (err) {
      setProfileForm((prev) => ({ ...prev, acceptingEmergency: !nextVal }));
      showToast(`Error updating emergency status: ${err.message}`);
    }
  };

  // ── Fleet: Register New Vehicle (Persists to MongoDB) ──────────────────────
  const handleAddAmbulance = async (e) => {
    e.preventDefault();
    if (!newVehicleNumber.trim()) {
      showToast('Vehicle registration number is required.');
      return;
    }
    try {
      await api.post('/ambulances', {
        vehicle: newVehicleNumber.trim().toUpperCase(),
        driver: newDriverName.trim() || 'Assigned Driver',
        driverPhone: newDriverPhone.trim() || '+91 90000 00000',
        hospitalId: hospital?.id,
      });
      showToast(`Registered ambulance ${newVehicleNumber.toUpperCase()} to fleet`);
      setShowAddAmbulanceModal(false);
      setNewVehicleNumber('');
      setNewDriverName('');
      setNewDriverPhone('');
      ambulances.reload?.();
    } catch (err) {
      showToast(`Registration error: ${err.message || 'Failed'}`);
    }
  };

  // ── Fleet: Edit Vehicle (Persists to MongoDB) ──────────────────────────────
  const handleEditAmbulanceSubmit = async (e) => {
    e.preventDefault();
    if (!showEditAmbulanceModal) return;
    try {
      await api.put(`/ambulances/${showEditAmbulanceModal.id}`, {
        vehicle: editVehicleNumber.trim().toUpperCase(),
        driver: editDriverName.trim(),
        driverPhone: editDriverPhone.trim(),
      });
      showToast(`Updated details for ambulance ${editVehicleNumber.toUpperCase()}`);
      setShowEditAmbulanceModal(null);
      ambulances.reload?.();
    } catch (err) {
      showToast(`Update error: ${err.message || 'Failed'}`);
    }
  };

  // ── Fleet: Remove Vehicle (Persists to MongoDB) ────────────────────────────
  const handleDeleteAmbulance = async (id, vehicle) => {
    if (!window.confirm(`Are you sure you want to decommission vehicle ${vehicle} from the active fleet?`)) return;
    try {
      await api.delete(`/ambulances/${id}`);
      showToast(`Decommissioned vehicle ${vehicle} from fleet`);
      ambulances.reload?.();
    } catch (err) {
      showToast(`Error: ${err.message || 'Failed to remove'}`);
    }
  };

  // ── Fleet: Update Vehicle Status (Persists to MongoDB) ────────────────────
  const handleUpdateAmbulanceStatus = async (id, vehicle, newStatus) => {
    try {
      await api.patch(`/ambulances/${id}`, { status: newStatus });
      showToast(`Ambulance ${vehicle} status updated to: ${newStatus.toUpperCase()}`);
      ambulances.reload?.();
    } catch (err) {
      showToast(`Status update failed: ${err.message || 'Invalid transition'}`);
    }
  };

  // ── Fleet: Structured Emergency 108 Dispatch ─────────────────────────────
  const handleEmergencyDispatch = async (e) => {
    e.preventDefault();
    if (!dispatchPickup.trim()) {
      showToast('Emergency pickup location is required.');
      return;
    }
    try {
      const res = await api.post('/ambulances/request', {
        hospitalId: hospital?.id,
        ambulanceId: selectedAmbulanceForDispatch || undefined,
        patientName: dispatchPatientName.trim() || 'Emergency Patient',
        pickup: dispatchPickup.trim(),
        urgency: dispatchUrgency,
        notes: dispatchNotes.trim(),
        eta: '10-15 mins',
      });
      showToast(`🚨 108 Ambulance ${res?.vehicle || ''} dispatched to ${dispatchPickup}!`);
      setShowDispatchModal(false);
      setDispatchPatientName('');
      setDispatchPickup('');
      setDispatchNotes('');
      setSelectedAmbulanceForDispatch('');
      ambulances.reload?.();
    } catch (err) {
      showToast(`Dispatch failed: ${err.message || 'No available vehicle'}`);
    }
  };

  // ── Referrals: Accept Referral with Bed & Department ─────────────────────
  const handleConfirmAcceptReferral = async (e) => {
    e.preventDefault();
    if (!showAcceptReferralModal || !hospital) return;
    const ref = showAcceptReferralModal;
    const assignedBed = assignedBedInput.trim() || 'General Ward (Allocated)';
    const assignedDept = assignedDeptInput.trim() || ref.specialty || 'General Medicine';

    try {
      await api.patch(`/referrals/${ref.id}`, {
        status: 'accepted',
        hospitalId: hospital.id,
        hospitalName: hospital.name,
        assignedBed,
        assignedDepartment: assignedDept,
        notes: referralResponseNotes.trim() || 'Referral accepted. Ward admission prepared.',
      });
      showToast(`Referral Accepted for ${ref.patientName} — Assigned: ${assignedBed}`);
      setShowAcceptReferralModal(null);
      setAssignedBedInput('');
      setAssignedDeptInput('');
      setReferralResponseNotes('');
      referrals.reload?.();
      hospitals.reload?.();
    } catch (err) {
      showToast(`Notice: ${err.message || 'Failed to accept referral'}`);
    }
  };

  // Referrals: Decline Referral
  const handleDeclineReferral = async (id, patientName) => {
    if (!window.confirm(`Decline and reroute referral for ${patientName}?`)) return;
    try {
      await api.patch(`/referrals/${id}`, {
        status: 'rejected',
        notes: 'Hospital bed capacity constraint. Rerouted to district command center.',
      });
      showToast(`Referral declined for ${patientName} — Rerouted back to network`);
      referrals.reload?.();
      hospitals.reload?.();
    } catch (err) {
      showToast(`Notice: ${err.message || 'Failed to decline referral'}`);
    }
  };

  const handleShowNotifications = async () => {
    try {
      const notifs = await api.get('/notifications');
      if (!notifs || notifs.length === 0) {
        showToast('No new notifications');
      } else {
        const top = notifs[0];
        showToast(`Alert: ${top.title} - ${top.message}`);
      }
    } catch {
      showToast('Notifications checked.');
    }
  };

  // Filtered Referrals
  const filteredReferrals = useMemo(() => {
    return referralList.filter((r) => {
      const q = searchQuery.toLowerCase();
      const matchSearch =
        !searchQuery ||
        (r.patientName && r.patientName.toLowerCase().includes(q)) ||
        (r.referringDoctor && r.referringDoctor.toLowerCase().includes(q)) ||
        (r.specialty && r.specialty.toLowerCase().includes(q)) ||
        (r.assignedBed && r.assignedBed.toLowerCase().includes(q));
      if (!matchSearch) return false;
      if (referralFilter === 'pending') return r.status === 'pending';
      if (referralFilter === 'accepted') return r.status === 'accepted';
      if (referralFilter === 'rejected') return r.status === 'rejected';
      if (referralFilter === 'emergency') return r.urgency === 'emergency' || r.urgency === 'high';
      return true;
    });
  }, [referralList, searchQuery, referralFilter]);

  // Loading State
  if (hospitals.loading && !hospital) {
    return (
      <div className="login-shell">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <span className="material-symbols-outlined" style={{ fontSize: 36, color: 'var(--primary)', animation: 'spin 1s linear infinite' }}>
            progress_activity
          </span>
          <p className="login-subtitle">Connecting to RuralCare Hospital Network…</p>
        </div>
      </div>
    );
  }

  // Error State if no hospital record exists
  if (!hospitals.loading && !hospital) {
    return (
      <div className="login-shell">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <span className="material-symbols-outlined" style={{ fontSize: 48, color: 'var(--emergency-red)' }}>warning</span>
          <h2 style={{ fontSize: 18, fontWeight: 700, margin: '10px 0 6px' }}>Hospital Record Not Found</h2>
          <p style={{ fontSize: 13, color: 'var(--on-surface-variant)', marginBottom: 16 }}>
            No registered hospital record linked to account {user?.email}. Please contact the system administrator.
          </p>
          <button className="btn btn-outline" onClick={onLogout}>Sign Out</button>
        </div>
      </div>
    );
  }

  return (
    <div className="hospital-shell">
      {/* ── Top Header Navigation ── */}
      <header className="top-header-bar">
        <div className="header-left">
          <button
            type="button"
            className="menu-toggle-btn"
            onClick={() => setSidebarOpen((prev) => !prev)}
            title={sidebarOpen ? 'Collapse Navigation' : 'Expand Navigation'}
            aria-label="Toggle navigation menu"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 22 }}>
              menu
            </span>
          </button>

          {/* Hospital Brand with Clickable Location */}
          <div className="navbar-hospital-brand">
            <div className="hospital-logo">
              <span className="material-symbols-outlined fill" style={{ fontSize: 20 }}>local_hospital</span>
            </div>
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <div className="navbar-hospital-name" title={hospital.name}>
                {hospital.name}
              </div>
              <button
                type="button"
                className="navbar-hospital-location-btn"
                onClick={() => setShowLocationPicker(true)}
                title="Click to view and update hospital location on interactive map"
              >
                <span className="material-symbols-outlined fill" style={{ fontSize: 13, color: 'var(--primary)' }}>location_on</span>
                <span className="navbar-hospital-location-text">
                  {hospitalLocation.address ? hospitalLocation.address.split(',').slice(0, 2).join(', ') : (hospital.address ? hospital.address.split(',').slice(0, 2).join(', ') : 'Set Hospital Location')}
                </span>
                <span className="material-symbols-outlined" style={{ fontSize: 12, opacity: 0.7 }}>edit</span>
              </button>
            </div>
          </div>
        </div>

        {/* ── Centered Search Bar ── */}
        <div className="header-center">
          <div className="search-bar-wrap">
            <span className="material-symbols-outlined">search</span>
            <input
              type="text"
              className="search-input"
              placeholder="Search referrals, patients, bed wards, ambulances..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {/* ── Header Right: Notifications & Staff Avatar ── */}
        <div className="header-right">
          <button className="icon-btn" title="Notifications" onClick={handleShowNotifications}>
            <span className="material-symbols-outlined">notifications</span>
          </button>
          <button className="icon-btn" title="Hospital Profile & Settings" onClick={() => setActiveNav('profile')}>
            <span className="material-symbols-outlined">settings</span>
          </button>

          <div className="admin-avatar" title={user?.name || hospital.name}>
            {(user?.name || hospital.name || 'RC').slice(0, 2).toUpperCase()}
          </div>
        </div>
      </header>

      {/* ── App Body: Sidebar + Main Content ── */}
      <div className="app-body">
        {/* ── Side Navigation ── */}
        <aside className={`sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
          <div className="sidebar-action-wrap">
            <button
              className="sidebar-btn"
              onClick={() => {
                setActiveNav('referrals');
                showToast('Viewing incoming patient referrals queue');
              }}
            >
              <span className="material-symbols-outlined fill">add</span>
              Review Referrals
            </button>
          </div>

          <nav className="sidebar-nav-list">
            <button
              className={`sidebar-nav-btn ${activeNav === 'dashboard' ? 'active' : ''}`}
              onClick={() => setActiveNav('dashboard')}
            >
              <span className="material-symbols-outlined" data-weight={activeNav === 'dashboard' ? 'fill' : 'normal'}>
                dashboard
              </span>
              <span>Dashboard</span>
            </button>

            <button
              className={`sidebar-nav-btn ${activeNav === 'referrals' ? 'active' : ''}`}
              onClick={() => setActiveNav('referrals')}
            >
              <span className="material-symbols-outlined">clinical_notes</span>
              <span>Referrals</span>
              {pendingReferrals.length > 0 && (
                <span className="sidebar-badge alert">{pendingReferrals.length}</span>
              )}
            </button>

            <button
              className={`sidebar-nav-btn ${activeNav === 'beds' ? 'active' : ''}`}
              onClick={() => setActiveNav('beds')}
            >
              <span className="material-symbols-outlined">bed</span>
              <span>Beds & Resources</span>
            </button>

            <button
              className={`sidebar-nav-btn ${activeNav === 'emergency' ? 'active' : ''}`}
              onClick={() => setActiveNav('emergency')}
            >
              <span className="material-symbols-outlined">emergency</span>
              <span>Emergency & Fleet</span>
              {dispatchedAmbulances.length > 0 && (
                <span className="sidebar-badge">{dispatchedAmbulances.length} Active</span>
              )}
            </button>

            <button
              className={`sidebar-nav-btn ${activeNav === 'departments' ? 'active' : ''}`}
              onClick={() => setActiveNav('departments')}
            >
              <span className="material-symbols-outlined">account_tree</span>
              <span>Departments</span>
            </button>

            <button
              className={`sidebar-nav-btn ${activeNav === 'profile' ? 'active' : ''}`}
              onClick={() => setActiveNav('profile')}
            >
              <span className="material-symbols-outlined">domain</span>
              <span>Hospital Profile</span>
            </button>
          </nav>

          <div className="sidebar-footer-box">
            <div style={{ padding: '4px 2px 0', fontSize: 11.5, color: 'var(--text-muted)' }}>
              Signed in as {user?.name || user?.email}
            </div>
            <button className="sidebar-signout-btn" onClick={onLogout}>
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>logout</span>
              Sign out
            </button>
          </div>
        </aside>

        {/* ── Canvas Body ── */}
        <main className="canvas-body">
          {urgentCommunityAlert && (
            <div style={{
              background: '#0f172a',
              border: '1px solid #1e293b',
              color: '#f8fafc',
              padding: '12px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              boxShadow: '0 4px 12px rgba(15,23,42,0.15)',
              marginBottom: 16,
              borderRadius: 'var(--radius-md)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600, fontSize: 13 }}>
                <span className="material-symbols-outlined fill" style={{ fontSize: 20, color: 'var(--primary-fixed-dim)' }}>notifications_active</span>
                <span>Community Care Map Incident: <strong style={{ color: '#ffffff' }}>{urgentCommunityAlert.emergencyType?.replace(/_/g, ' ').toUpperCase()}</strong> at {urgentCommunityAlert.address || 'GPS Coordinate Lock'}</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    setActiveNav('emergency');
                    setUrgentCommunityAlert(null);
                  }}
                >
                  Respond in Fleet Command
                </button>
                <button
                  className="btn btn-sm btn-outline"
                  style={{ borderColor: 'rgba(255,255,255,0.6)', color: '#fff' }}
                  onClick={() => setUrgentCommunityAlert(null)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {/* ══════════════════════════════════════════════════════════════════
              VIEW 1: DASHBOARD OVERVIEW
             ══════════════════════════════════════════════════════════════════ */}
          {activeNav === 'dashboard' && (() => {
            const wardConfig = [
              { key: 'general', title: 'General Ward', subtitle: 'Inpatient Care', icon: 'hotel', defaultTotal: 20 },
              { key: 'icu', title: 'ICU & Critical Care', subtitle: 'Intensive Monitoring', icon: 'monitor_heart', defaultTotal: 5 },
              { key: 'emergency', title: 'Emergency Trauma Bay', subtitle: 'Immediate Resuscitation', icon: 'emergency', defaultTotal: 10 },
              { key: 'ventilator', title: 'Ventilator / Life Support', subtitle: 'Advanced Respiratory', icon: 'air', defaultTotal: 5 },
            ];

            const totalCapacitySum = wardConfig.reduce((acc, w) => acc + (hospital.totalBeds?.[w.key] ?? w.defaultTotal), 0);
            const totalAvailableBeds = wardConfig.reduce((acc, w) => acc + (hospital.beds?.[w.key] ?? 0), 0);
            const totalOccupiedBeds = Math.max(0, totalCapacitySum - totalAvailableBeds);
            const overallOccupancyRate = totalCapacitySum > 0 ? Math.round((totalOccupiedBeds / totalCapacitySum) * 100) : 0;
            const totalBloodUnits = DEFAULT_BLOOD_GROUPS.reduce((acc, g) => acc + (hospital.blood?.[g] ?? 0), 0);
            const lowBloodCount = DEFAULT_BLOOD_GROUPS.filter(g => (hospital.blood?.[g] ?? 0) <= 2).length;
            const activeIncidents = communityIncidents.filter(i => i.status !== 'resolved');

            return (
              <>
                <div className="page-heading-block">
                  <div>
                    <h1 className="page-title">
                      Welcome, {user?.name || hospital.name}
                    </h1>
                    <p className="page-subtitle">
                      Executive operational command console for {hospital.name} ({hospital.type || 'District Hospital'}).
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${profileForm.acceptingEmergency ? 'btn-primary' : 'btn-outline'}`}
                      style={{ borderColor: profileForm.acceptingEmergency ? 'transparent' : 'var(--outline-variant)' }}
                      onClick={handleToggleEmergencyAcceptance}
                      title="Click to toggle emergency trauma reception status"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                        {profileForm.acceptingEmergency ? 'check_circle' : 'pause_circle'}
                      </span>
                      {profileForm.acceptingEmergency ? '24×7 Trauma Reception Active' : 'Trauma Reception Paused'}
                    </button>
                    <span className="chip chip-slate">
                      <span className="material-symbols-outlined" style={{ fontSize: 14, marginRight: 4, verticalAlign: 'middle' }}>sync</span>
                      Live MongoDB
                    </span>
                  </div>
                </div>

                {/* 4-Cube Executive KPI Summary Grid */}
                <div className="kpi-4-grid" style={{ marginBottom: 24 }}>
                  <div className="kpi-card" onClick={() => setActiveNav('referrals')} style={{ cursor: 'pointer' }}>
                    <div className="kpi-card-head">
                      <span className="kpi-title">Incoming Referrals</span>
                      <div className="kpi-icon-wrap" style={{ color: 'var(--primary)' }}>
                        <span className="material-symbols-outlined">clinical_notes</span>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-value">{referralList.length}</div>
                      <div className="kpi-footer-sub">
                        <span style={{ color: pendingReferrals.length > 0 ? '#b45309' : 'inherit', fontWeight: 600 }}>
                          {pendingReferrals.length} awaiting response
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="kpi-card" onClick={() => setActiveNav('beds')} style={{ cursor: 'pointer' }}>
                    <div className="kpi-card-head">
                      <span className="kpi-title">Ward Bed Capacity</span>
                      <div className="kpi-icon-wrap" style={{ color: '#0284c7' }}>
                        <span className="material-symbols-outlined">hotel</span>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-value" style={{ color: '#0369a1' }}>
                        {totalAvailableBeds} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>/ {totalCapacitySum}</span>
                      </div>
                      <div className="kpi-footer-sub">
                        <span>{overallOccupancyRate}% current hospital occupancy</span>
                      </div>
                    </div>
                  </div>

                  <div className="kpi-card" onClick={() => setActiveNav('emergency')} style={{ cursor: 'pointer' }}>
                    <div className="kpi-card-head">
                      <span className="kpi-title">108 Fleet Readiness</span>
                      <div className="kpi-icon-wrap" style={{ color: '#16a34a' }}>
                        <span className="material-symbols-outlined">airport_shuttle</span>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-value" style={{ color: '#166534' }}>
                        {availableAmbulances.length} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>Ready</span>
                      </div>
                      <div className="kpi-footer-sub">
                        <span>{dispatchedAmbulances.length} in transit · {ambulanceList.length} total</span>
                      </div>
                    </div>
                  </div>

                  <div className="kpi-card" onClick={() => setActiveNav('emergency')} style={{ cursor: 'pointer' }}>
                    <div className="kpi-card-head">
                      <span className="kpi-title">Live Care Map Incidents</span>
                      <div className="kpi-icon-wrap" style={{ color: '#4f46e5' }}>
                        <span className="material-symbols-outlined">campaign</span>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-value" style={{ color: 'var(--on-surface)' }}>
                        {activeIncidents.length} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>Active</span>
                      </div>
                      <div className="kpi-footer-sub">
                        <span>Direct citizen radar reports</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Dashboard Two-Column Command Layout */}
                <div className="dashboard-grid-layout">
                  {/* Left Column: Referrals Triage & Ward Meters */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                    {/* Action Required Incoming Referrals */}
                    <div className="panel-white-card" style={{ marginBottom: 0 }}>
                      <div className="panel-title-bar">
                        <div>
                          <h3 className="panel-heading">Incoming Referrals (Action Required)</h3>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0' }}>
                            Patient transfer requests from PHC and community health centers.
                          </p>
                        </div>
                        <button className="btn btn-outline btn-sm" onClick={() => setActiveNav('referrals')}>
                          View Full Inbox ({pendingReferrals.length}) →
                        </button>
                      </div>

                      <div className="stitch-table-card" style={{ marginBottom: 0, boxShadow: 'none' }}>
                        <table className="stitch-table">
                          <thead>
                            <tr>
                              <th>Patient Name</th>
                              <th>Referring Doctor</th>
                              <th>Department</th>
                              <th>Triage Urgency</th>
                              <th style={{ textAlign: 'right' }}>Review Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pendingReferrals.slice(0, 4).map((ref) => {
                              const ug = URGENCY[ref.urgency] || URGENCY.routine;
                              return (
                                <tr key={ref.id}>
                                  <td>
                                    <div style={{ fontWeight: 700, color: 'var(--on-surface)' }}>{ref.patientName || 'Patient'}</div>
                                    <div style={{ fontSize: 11.5, color: 'var(--on-surface-variant)' }}>ID: {ref.id}</div>
                                  </td>
                                  <td>{ref.referringDoctor || 'Medical Officer'}</td>
                                  <td>
                                    <span className="chip chip-teal">{ref.specialty || 'General Medicine'}</span>
                                  </td>
                                  <td>
                                    <span className={`chip ${ug.chip}`}>{ug.label}</span>
                                  </td>
                                  <td style={{ textAlign: 'right' }}>
                                    <button
                                      className="btn btn-primary btn-sm"
                                      onClick={() => {
                                        setShowAcceptReferralModal(ref);
                                        setAssignedBedInput('');
                                        setAssignedDeptInput(ref.specialty || 'General Medicine');
                                      }}
                                    >
                                      Review & Assign Bed
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                            {!pendingReferrals.length && (
                              <tr>
                                <td colSpan={5} style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: 32, color: '#16a34a' }}>check_circle</span>
                                    <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--on-surface)' }}>All referrals triaged</span>
                                    <span style={{ fontSize: 12 }}>No pending patient transfer requests awaiting response.</span>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Live Ward Bed Capacity */}
                    <div className="panel-white-card" style={{ marginBottom: 0 }}>
                      <div className="panel-title-bar">
                        <div>
                          <h3 className="panel-heading">Live Ward Bed Allocation</h3>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0' }}>
                            Occupancy breakdown across primary clinical wards.
                          </p>
                        </div>
                        <button className="btn btn-outline btn-sm" onClick={() => setActiveNav('beds')}>
                          Manage All Beds →
                        </button>
                      </div>

                      <div className="bed-meter-grid" style={{ marginBottom: 0 }}>
                        {wardConfig.map((ward) => {
                          const avail = hospital.beds?.[ward.key] ?? 0;
                          const total = hospital.totalBeds?.[ward.key] ?? ward.defaultTotal;
                          const occupied = Math.max(0, total - avail);
                          const pct = total > 0 ? Math.min(100, Math.round((occupied / total) * 100)) : 0;

                          return (
                            <div className="bed-box" key={ward.key}>
                              <div>
                                <div className="bed-box-title-row">
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <div className="ward-icon-wrap" style={{ width: 32, height: 32 }}>
                                      <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{ward.icon}</span>
                                    </div>
                                    <span className="bed-box-name">{ward.title}</span>
                                  </div>
                                </div>
                                <div className="bed-box-val" style={{ fontSize: 22, marginTop: 4 }}>
                                  <span>{avail}</span>
                                  <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>/ {total} Beds</span>
                                </div>
                                <div className="progress-track" style={{ margin: '8px 0' }}>
                                  <div
                                    className={`progress-fill-green ${avail <= 2 ? 'alert' : ''}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b' }}>
                                  <span>Occupied: {occupied}</span>
                                  <span>{pct}% full</span>
                                </div>
                              </div>
                              <div className="stepper-actions" style={{ marginTop: 10 }}>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => handleAdjustBed(ward.key, -1)}
                                  disabled={avail <= 0}
                                  title="Occupy bed"
                                >
                                  − Occupy
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => handleAdjustBed(ward.key, 1)}
                                  title="Release bed"
                                >
                                  + Release
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Emergency & 108 Fleet Radar + Resources Summary */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                    {/* Emergency & 108 Fleet Status */}
                    <div className="panel-white-card" style={{ marginBottom: 0 }}>
                      <div className="panel-title-bar">
                        <div>
                          <h3 className="panel-heading">108 Fleet & Emergency Radar</h3>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0' }}>
                            Real-time dispatch coordination.
                          </p>
                        </div>
                        <button className="btn btn-outline btn-sm" onClick={() => setActiveNav('emergency')}>
                          Fleet Command →
                        </button>
                      </div>

                      {/* Active Incidents Overview */}
                      <div style={{ marginBottom: 16 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--on-surface)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="material-symbols-outlined" style={{ fontSize: 16, color: '#0284c7' }}>radar</span>
                          <span>Active Community Reports ({activeIncidents.length})</span>
                        </div>
                        {activeIncidents.slice(0, 2).map((inc) => (
                          <div
                            key={inc.id || inc._id}
                            style={{
                              padding: '10px 12px',
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                              borderRadius: 8,
                              marginBottom: 8,
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                              <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--on-surface)' }}>
                                {inc.emergencyType?.replace(/_/g, ' ').toUpperCase()}
                              </span>
                              <span style={{ fontSize: 11, color: '#64748b', textTransform: 'capitalize' }}>
                                {inc.status}
                              </span>
                            </div>
                            <div style={{ fontSize: 11.5, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              📍 {inc.address || `${inc.latitude}, ${inc.longitude}`}
                            </div>
                          </div>
                        ))}
                        {!activeIncidents.length && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic', padding: '6px 0' }}>
                            No active community emergency incidents currently reported.
                          </div>
                        )}
                      </div>

                      {/* Fleet Vehicles Status */}
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--on-surface)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="material-symbols-outlined" style={{ fontSize: 16, color: '#16a34a' }}>directions_car</span>
                          <span>Assigned Fleet Units ({ambulanceList.length})</span>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {ambulanceList.slice(0, 3).map((amb) => {
                            const isAvail = amb.status === 'available';
                            return (
                              <div
                                key={amb.id || amb._id}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '8px 12px',
                                  background: '#f8fafc',
                                  border: '1px solid #e2e8f0',
                                  borderRadius: 6,
                                  fontSize: 12.5,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: isAvail ? '#16a34a' : '#0284c7' }} />
                                  <strong style={{ color: 'var(--on-surface)' }}>{amb.plateNumber}</strong>
                                  <span style={{ color: '#64748b', fontSize: 11 }}>({amb.vehicleType || 'Basic Life'})</span>
                                </div>
                                <span style={{ fontSize: 11, fontWeight: 600, color: isAvail ? '#166534' : '#0369a1' }}>
                                  {isAvail ? 'Ready' : 'Dispatched'}
                                </span>
                              </div>
                            );
                          })}
                          {!ambulanceList.length && (
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                              No ambulances currently registered to this facility.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Blood Bank & Resources Quick Monitor */}
                    <div className="panel-white-card" style={{ marginBottom: 0 }}>
                      <div className="panel-title-bar">
                        <div>
                          <h3 className="panel-heading">Hospital Resources Summary</h3>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0' }}>
                            Blood inventory and verified diagnostics.
                          </p>
                        </div>
                        <button className="btn btn-outline btn-sm" onClick={() => setActiveNav('beds')}>
                          Manage →
                        </button>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                        <div style={{ padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                          <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Blood Reserve</div>
                          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--on-surface)', marginTop: 2 }}>{totalBloodUnits} <span style={{ fontSize: 12, fontWeight: 500 }}>Units</span></div>
                          <div style={{ fontSize: 11, color: lowBloodCount > 0 ? '#b45309' : '#166534', marginTop: 4 }}>
                            {lowBloodCount > 0 ? `${lowBloodCount} groups low` : 'Adequate stock'}
                          </div>
                        </div>

                        <div style={{ padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                          <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>Diagnostics</div>
                          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--on-surface)', marginTop: 2 }}>{(hospital.diagnostics || []).length} <span style={{ fontSize: 12, fontWeight: 500 }}>Active</span></div>
                          <div style={{ fontSize: 11, color: '#166534', marginTop: 4 }}>
                            Verified in DB
                          </div>
                        </div>
                      </div>

                      <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: 6, border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: '#475569' }}>
                        <span className="material-symbols-outlined" style={{ fontSize: 16, color: 'var(--primary)' }}>verified_user</span>
                        <span>Hospital systems synchronized with RuralCare Citizen App & Doctor Triage.</span>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}

          {/* ══════════════════════════════════════════════════════════════════
              VIEW 2: REFERRALS TRIAGE INBOX
             ══════════════════════════════════════════════════════════════════ */}
          {activeNav === 'referrals' && (
            <>
              <div className="page-heading-block">
                <div>
                  <h1 className="page-title">Referral Triage Inbox</h1>
                  <p className="page-subtitle">Incoming patient referrals from rural PHCs and teleconsultations.</p>
                </div>
              </div>

              {/* Filter Controls Bar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, gap: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    className={`btn btn-sm ${referralFilter === 'all' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setReferralFilter('all')}
                  >
                    All ({referralList.length})
                  </button>
                  <button
                    className={`btn btn-sm ${referralFilter === 'pending' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setReferralFilter('pending')}
                  >
                    Pending ({pendingReferrals.length})
                  </button>
                  <button
                    className={`btn btn-sm ${referralFilter === 'accepted' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setReferralFilter('accepted')}
                  >
                    Accepted ({acceptedReferrals.length})
                  </button>
                  <button
                    className={`btn btn-sm ${referralFilter === 'emergency' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setReferralFilter('emergency')}
                  >
                    Emergency Trauma
                  </button>
                </div>

                <input
                  type="text"
                  placeholder="Search patient, doctor, ward..."
                  style={{
                    height: 38,
                    padding: '0 14px',
                    border: '1px solid var(--outline-variant)',
                    borderRadius: 'var(--radius-md)',
                    fontSize: 13,
                    background: '#fff',
                    outline: 'none',
                    width: 260,
                  }}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="referral-grid">
                {filteredReferrals.map((ref) => {
                  const ug = URGENCY[ref.urgency] || URGENCY.routine;
                  const isPending = ref.status === 'pending';
                  const isAccepted = ref.status === 'accepted';
                  const isDeclined = ref.status === 'rejected';

                  return (
                    <div className="referral-item-card" key={ref.id}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div>
                            <div className="patient-name-title">{ref.patientName || 'Patient'}</div>
                            <div className="doctor-origin-sub">
                              Dr. {ref.referringDoctor || 'Medical Officer'} · {ref.createdAt ? new Date(ref.createdAt).toLocaleDateString() : 'Recent'}
                            </div>
                          </div>
                          <span className={`chip ${isPending ? 'chip-amber' : isAccepted ? 'chip-green' : 'chip-red'}`}>
                            {isPending ? 'Pending Action' : isAccepted ? 'Accepted' : 'Declined'}
                          </span>
                        </div>

                        <div className="referral-tags-row">
                          <span className="chip chip-teal">{ref.specialty || 'General Medicine'}</span>
                          <span className={`chip ${ug.chip}`}>{ug.label}</span>
                          {ref.beds && (
                            <span className="chip" style={{ background: 'var(--surface-dim)', color: 'var(--on-surface-variant)' }}>
                              Bed Type: {ref.beds}
                            </span>
                          )}
                        </div>

                        {ref.reason && (
                          <div style={{ fontSize: 12.5, color: 'var(--on-surface)', margin: '6px 0' }}>
                            <b>Clinical Reason:</b> {ref.reason}
                          </div>
                        )}

                        {ref.diagnostics && ref.diagnostics.length > 0 && (
                          <div style={{ fontSize: 12, color: 'var(--on-surface-variant)', marginBottom: 8 }}>
                            Required Diagnostics: <b>{ref.diagnostics.join(', ')}</b>
                          </div>
                        )}

                        {ref.notes && (
                          <div className="clinical-notes-box">
                            <b>Notes:</b> {ref.notes}
                          </div>
                        )}
                      </div>

                      <div style={{ marginTop: 12 }}>
                        {isPending ? (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                setShowAcceptReferralModal(ref);
                                setAssignedBedInput('');
                                setAssignedDeptInput(ref.specialty || 'General Medicine');
                              }}
                            >
                              Accept & Assign Bed
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDeclineReferral(ref.id, ref.patientName)}
                            >
                              Decline
                            </button>
                          </div>
                        ) : isAccepted ? (
                          <div style={{ padding: '8px 12px', background: 'var(--success-soft)', borderRadius: 'var(--radius-sm)', fontSize: 12, fontWeight: 700, color: 'var(--success-text)', display: 'flex', justifyContent: 'space-between' }}>
                            <span>Bed Reserved & Confirmed</span>
                            <span>{ref.assignedBed || 'Bed Allocated'}</span>
                          </div>
                        ) : (
                          <div style={{ padding: '8px 12px', background: 'var(--emergency-soft)', borderRadius: 'var(--radius-sm)', fontSize: 12, color: 'var(--emergency-red)' }}>
                            Rerouted back to District Network
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {!filteredReferrals.length && (
                  <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '48px 20px', background: '#fff', borderRadius: 'var(--radius-lg)', border: '1px solid var(--outline-variant)' }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 42, color: 'var(--on-surface-variant)' }}>inbox</span>
                    <p style={{ marginTop: 8, color: 'var(--on-surface-variant)', fontSize: 13.5 }}>
                      No referrals found matching the selected filter.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              VIEW 3: BEDS & RESOURCES MANAGEMENT
             ══════════════════════════════════════════════════════════════════ */}
          {/* ══════════════════════════════════════════════════════════════════
              VIEW 3: BEDS & RESOURCES MANAGEMENT
             ══════════════════════════════════════════════════════════════════ */}
          {activeNav === 'beds' && (() => {
            const wardConfig = [
              { key: 'general', title: 'General Medical Ward', subtitle: 'Inpatient Care', icon: 'hotel', defaultTotal: 20 },
              { key: 'icu', title: 'ICU & Critical Care', subtitle: 'Intensive Monitoring', icon: 'monitor_heart', defaultTotal: 5 },
              { key: 'emergency', title: 'Emergency Trauma Bay', subtitle: 'Immediate Resuscitation', icon: 'emergency', defaultTotal: 10 },
              { key: 'ventilator', title: 'Ventilator / Life Support', subtitle: 'Advanced Respiratory', icon: 'air', defaultTotal: 5 },
            ];

            const totalCapacitySum = wardConfig.reduce((acc, w) => acc + (hospital.totalBeds?.[w.key] ?? w.defaultTotal), 0);
            const totalAvailableBeds = wardConfig.reduce((acc, w) => acc + (hospital.beds?.[w.key] ?? 0), 0);
            const totalOccupiedBeds = Math.max(0, totalCapacitySum - totalAvailableBeds);
            const overallOccupancyRate = totalCapacitySum > 0 ? Math.round((totalOccupiedBeds / totalCapacitySum) * 100) : 0;
            const totalBloodUnits = DEFAULT_BLOOD_GROUPS.reduce((acc, g) => acc + (hospital.blood?.[g] ?? 0), 0);
            const diagnosticsCount = (hospital.diagnostics || []).length;

            return (
              <>
                <div className="page-heading-block">
                  <div>
                    <h1 className="page-title">Beds & Resource Management</h1>
                    <p className="page-subtitle">Real-time ward occupancy, blood bank reserves, and clinical diagnostic infrastructure.</p>
                  </div>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <span className="chip chip-slate">
                      <span className="material-symbols-outlined" style={{ fontSize: 14, marginRight: 4, verticalAlign: 'middle' }}>sync</span>
                      Live MongoDB Sync
                    </span>
                  </div>
                </div>

                {/* 4-Cube Executive KPI Summary */}
                <div className="kpi-4-grid" style={{ marginBottom: 20 }}>
                  <div className="kpi-card">
                    <div className="kpi-card-head">
                      <span className="kpi-title">Total Ward Capacity</span>
                      <div className="kpi-icon-wrap" style={{ color: 'var(--primary)' }}>
                        <span className="material-symbols-outlined">hotel</span>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-value" style={{ color: 'var(--on-surface)' }}>
                        {totalCapacitySum} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>Beds</span>
                      </div>
                      <div className="kpi-footer-sub">
                        <span>Across 4 specialized hospital wards</span>
                      </div>
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-card-head">
                      <span className="kpi-title">Available Beds</span>
                      <div className="kpi-icon-wrap" style={{ color: '#0284c7' }}>
                        <span className="material-symbols-outlined">check_circle</span>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-value" style={{ color: '#0369a1' }}>
                        {totalAvailableBeds} <span style={{ fontSize: 13, fontWeight: 500, color: '#0284c7' }}>Vacant</span>
                      </div>
                      <div className="kpi-footer-sub">
                        <span>{overallOccupancyRate}% current hospital occupancy</span>
                      </div>
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-card-head">
                      <span className="kpi-title">Blood Bank Reserves</span>
                      <div className="kpi-icon-wrap" style={{ color: '#475569' }}>
                        <span className="material-symbols-outlined">bloodtype</span>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-value" style={{ color: 'var(--on-surface)' }}>
                        {totalBloodUnits} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>Units</span>
                      </div>
                      <div className="kpi-footer-sub">
                        <span>8 blood groups tracked in storage</span>
                      </div>
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-card-head">
                      <span className="kpi-title">Active Diagnostics</span>
                      <div className="kpi-icon-wrap" style={{ color: 'var(--primary)' }}>
                        <span className="material-symbols-outlined">medical_services</span>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-value" style={{ color: 'var(--on-surface)' }}>
                        {diagnosticsCount} <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>Services</span>
                      </div>
                      <div className="kpi-footer-sub">
                        <span>Verified & active in dispatch network</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Ward Bed Capacity Grid */}
                <div className="panel-white-card" style={{ marginBottom: 20 }}>
                  <div className="panel-title-bar">
                    <div>
                      <h3 className="panel-heading">Ward Bed Capacity & Occupancy</h3>
                      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0' }}>
                        Allocate and release beds in real-time as patients are admitted or discharged.
                      </p>
                    </div>
                    <span className="chip chip-slate">Live Ward Roster</span>
                  </div>

                  <div className="bed-meter-grid">
                    {wardConfig.map((ward) => {
                      const avail = hospital.beds?.[ward.key] ?? 0;
                      const total = hospital.totalBeds?.[ward.key] ?? ward.defaultTotal;
                      const occupied = Math.max(0, total - avail);
                      const occupancyPct = total > 0 ? Math.min(100, Math.round((occupied / total) * 100)) : 0;

                      return (
                        <div className="bed-box" key={ward.key}>
                          <div>
                            <div className="bed-box-title-row">
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <div className="ward-icon-wrap">
                                  <span className="material-symbols-outlined" style={{ fontSize: 20 }}>
                                    {ward.icon}
                                  </span>
                                </div>
                                <div>
                                  <div className="bed-box-name">{ward.title}</div>
                                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{ward.subtitle}</div>
                                </div>
                              </div>
                            </div>

                            <div className="bed-box-val" style={{ marginTop: 6 }}>
                              <span>{avail}</span>
                              <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>
                                / {total} Total Beds
                              </span>
                            </div>

                            <div className="progress-track">
                              <div
                                className={`progress-fill-green ${avail <= 2 ? 'alert' : ''}`}
                                style={{ width: `${occupancyPct}%` }}
                              />
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#64748b' }}>
                              <span>Occupied: <strong>{occupied}</strong></span>
                              <span>{occupancyPct}% full</span>
                            </div>
                          </div>

                          <div className="stepper-actions">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleAdjustBed(ward.key, -1)}
                              disabled={avail <= 0}
                              title="Admit patient / Occupy bed"
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 15 }}>remove</span>
                              Occupy
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleAdjustBed(ward.key, 1)}
                              title="Discharge patient / Release bed"
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 15 }}>add</span>
                              Release
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Two-Column Lower Split: Blood Bank Reserves & Diagnostics */}
                <div className="resources-two-column-grid">
                  {/* Blood Bank Matrix */}
                  <div className="panel-white-card">
                    <div>
                      <div className="panel-title-bar">
                        <div>
                          <h3 className="panel-heading">Blood Bank Reserve Units</h3>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0' }}>
                            ABO/Rh stock inventory for emergency transfusion readiness.
                          </p>
                        </div>
                        <span className="chip chip-slate">{totalBloodUnits} Total Units</span>
                      </div>

                      <div className="blood-reserve-grid">
                        {DEFAULT_BLOOD_GROUPS.map((group) => {
                          const units = hospital.blood?.[group] ?? 0;
                          const isShort = units <= 2;
                          return (
                            <div key={group} className="blood-card-cell">
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                                  <span className="blood-group-label">{group}</span>
                                  <span
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 600,
                                      padding: '1px 5px',
                                      borderRadius: 4,
                                      background: isShort ? '#fef3c7' : '#f1f5f9',
                                      color: isShort ? '#b45309' : '#64748b',
                                    }}
                                  >
                                    {isShort ? 'Low' : 'OK'}
                                  </span>
                                </div>

                                <div className="blood-units-number">{units}</div>
                                <div style={{ fontSize: 11, color: '#64748b', marginBottom: 6 }}>
                                  Units Stored
                                </div>
                              </div>

                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginTop: 4 }}>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  style={{ padding: 0, height: 26, fontSize: 13, color: '#475569' }}
                                  onClick={() => handleAdjustBlood(group, -1)}
                                  disabled={units <= 0}
                                  title={`Decrement 1 unit of ${group}`}
                                >
                                  <span className="material-symbols-outlined" style={{ fontSize: 14 }}>remove</span>
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  style={{ padding: 0, height: 26, fontSize: 13, color: 'var(--primary)', borderColor: 'var(--outline-variant)' }}
                                  onClick={() => handleAdjustBlood(group, 1)}
                                  title={`Add 1 unit of ${group}`}
                                >
                                  <span className="material-symbols-outlined" style={{ fontSize: 14 }}>add</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Operational Diagnostics Manager */}
                  <div className="panel-white-card">
                    <div>
                      <div className="panel-title-bar">
                        <div>
                          <h3 className="panel-heading">Operational Diagnostics</h3>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '2px 0 0' }}>
                            Clinical modalities available for active patient intake.
                          </p>
                        </div>
                        <span className="chip chip-slate">{diagnosticsCount} Modalities Active</span>
                      </div>

                      {/* Structured Modalities Grid */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, marginBottom: 14, maxHeight: 185, overflowY: 'auto' }}>
                        {(hospital.diagnostics || []).map((d) => (
                          <div
                            key={d}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '7px 10px',
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                              borderRadius: 6,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                              <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#16a34a', flexShrink: 0 }} />
                              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--on-surface)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {d}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveDiagnostic(d)}
                              style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 2, display: 'flex', color: '#94a3b8' }}
                              title={`Remove ${d}`}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>close</span>
                            </button>
                          </div>
                        ))}
                        {(!hospital.diagnostics || hospital.diagnostics.length === 0) && (
                          <div style={{ gridColumn: 'span 2', fontSize: 12.5, color: 'var(--on-surface-variant)', fontStyle: 'italic', padding: '10px 0' }}>
                            No diagnostic services currently registered.
                          </div>
                        )}
                      </div>

                      {/* Add Diagnostic Form */}
                      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                        <input
                          type="text"
                          className="form-input"
                          placeholder="e.g. MRI 1.5T, CT Scan, Ultrasound, CBC..."
                          value={newDiagnosticName}
                          onChange={(e) => setNewDiagnosticName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') handleAddDiagnostic(); }}
                          style={{ flex: 1, height: 36, fontSize: 12.5 }}
                        />
                        <button type="button" className="btn btn-primary btn-sm" onClick={handleAddDiagnostic} style={{ flexShrink: 0, height: 36 }}>
                          <span className="material-symbols-outlined" style={{ fontSize: 15 }}>add</span>
                          Add
                        </button>
                      </div>

                      {/* Quick add popular modalities */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                        <span style={{ fontSize: 11, color: '#64748b' }}>Quick add:</span>
                        {['Digital X-Ray', 'CT Scan 64-Slice', '4D Ultrasound', 'CBC Analyzer', '12-Lead ECG', 'MRI 1.5T']
                          .filter((s) => !(hospital.diagnostics || []).includes(s))
                          .slice(0, 4)
                          .map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => {
                                const updated = [...(hospital.diagnostics || []), s];
                                api.patch(`/hospitals/${hospital.id}`, { diagnostics: updated })
                                  .then(() => {
                                    showToast(`Added ${s}`);
                                    hospitals.reload?.();
                                  })
                                  .catch((err) => showToast(`Error: ${err.message}`));
                              }}
                              style={{
                                border: '1px dashed #cbd5e1',
                                background: '#f8fafc',
                                borderRadius: 4,
                                padding: '2px 7px',
                                fontSize: 11,
                                color: '#475569',
                                cursor: 'pointer',
                              }}
                            >
                              + {s}
                            </button>
                          ))}
                      </div>
                    </div>

                    {/* Integration Note (pinned to bottom) */}
                    <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid #f1f5f9', display: 'flex', gap: 10, alignItems: 'center', fontSize: 12, color: '#475569' }}>
                      <span className="material-symbols-outlined" style={{ fontSize: 18, color: 'var(--primary)', flexShrink: 0 }}>verified</span>
                      <span>Registered modalities are dynamically synchronized with 108 Emergency triage to route patients to appropriate care units.</span>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}

          {/* ══════════════════════════════════════════════════════════════════
              VIEW 4: EMERGENCY & 108 FLEET COMMAND
             ══════════════════════════════════════════════════════════════════ */}
          {/* ══════════════════════════════════════════════════════════════════
              VIEW 4: EMERGENCY & 108 FLEET COMMAND
             ══════════════════════════════════════════════════════════════════ */}
          {activeNav === 'emergency' && (
            <>
              <div className="page-heading-block">
                <div>
                  <h1 className="page-title">Emergency & 108 Fleet Command</h1>
                  <p className="page-subtitle">Real-time incident response triage, ambulance dispatch, and fleet coordination.</p>
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    className="btn btn-outline"
                    onClick={() => setShowAddAmbulanceModal(true)}
                  >
                    + Register Ambulance
                  </button>
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      const avail = availableAmbulances[0];
                      setSelectedAmbulanceForDispatch(avail ? avail.id : '');
                      setShowDispatchModal(true);
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 18, marginRight: 6 }}>
                      local_shipping
                    </span>
                    Dispatch 108 Ambulance
                  </button>
                </div>
              </div>

              {/* Clinical Overview KPI Metrics (4 Cube Grid Side-by-Side) */}
              <div className="kpi-4-grid">
                <div className="kpi-card">
                  <div className="kpi-card-head">
                    <span className="kpi-title">Active Care Map Incidents</span>
                    <div className="kpi-icon-wrap" style={{ color: 'var(--primary)' }}>
                      <span className="material-symbols-outlined">campaign</span>
                    </div>
                  </div>
                  <div>
                    <div className="kpi-value" style={{ color: 'var(--on-surface)' }}>
                      {communityIncidents.filter(i => i.status !== 'resolved').length}
                    </div>
                    <div className="kpi-footer-sub">
                      <span>{communityIncidents.length} total recorded reports</span>
                    </div>
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-card-head">
                    <span className="kpi-title">Ambulances En Route</span>
                    <div className="kpi-icon-wrap" style={{ color: '#0284c7' }}>
                      <span className="material-symbols-outlined">directions_car</span>
                    </div>
                  </div>
                  <div>
                    <div className="kpi-value" style={{ color: '#0369a1' }}>
                      {dispatchedAmbulances.length}
                    </div>
                    <div className="kpi-footer-sub">
                      <span>Active hospital dispatches</span>
                    </div>
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-card-head">
                    <span className="kpi-title">Standby Fleet Available</span>
                    <div className="kpi-icon-wrap" style={{ color: '#16a34a' }}>
                      <span className="material-symbols-outlined">check_circle</span>
                    </div>
                  </div>
                  <div>
                    <div className="kpi-value" style={{ color: '#166534' }}>
                      {availableAmbulances.length}
                    </div>
                    <div className="kpi-footer-sub">
                      <span>Ready for immediate deployment</span>
                    </div>
                  </div>
                </div>

                <div className="kpi-card">
                  <div className="kpi-card-head">
                    <span className="kpi-title">Total Registered Fleet</span>
                    <div className="kpi-icon-wrap" style={{ color: 'var(--primary)' }}>
                      <span className="material-symbols-outlined">local_hospital</span>
                    </div>
                  </div>
                  <div>
                    <div className="kpi-value" style={{ color: 'var(--on-surface)' }}>
                      {ambulanceList.length}
                    </div>
                    <div className="kpi-footer-sub">
                      <span>Vehicles in hospital registry</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Community Emergency Incidents Feed */}
              <div className="panel-white-card" style={{ marginBottom: 20 }}>
                <div className="panel-title-bar" style={{ paddingBottom: 12, borderBottom: '1px solid var(--outline-light)', marginBottom: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{
                      width: 36,
                      height: 36,
                      borderRadius: 8,
                      background: 'var(--primary-light)',
                      border: '1px solid rgba(0, 104, 95, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--primary)',
                    }}>
                      <span className="material-symbols-outlined fill" style={{ fontSize: 20 }}>crisis_alert</span>
                    </div>
                    <div>
                      <h3 className="panel-heading" style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--on-surface)' }}>
                        Live Community Incident Feed
                      </h3>
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
                        Direct citizen reports broadcast to Care Map ({communityIncidents.filter(i => i.status !== 'resolved').length} active cases)
                      </p>
                    </div>
                  </div>
                  <span className="chip chip-teal">Live Care Radar</span>
                </div>

                {communityIncidents.length === 0 ? (
                  <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, background: 'var(--background)', borderRadius: 'var(--radius-md)' }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 36, color: '#94a3b8', display: 'block', margin: '0 auto 8px' }}>check_circle</span>
                    No active community incidents reported. Active radar is continuously monitoring submissions.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 12 }}>
                    {communityIncidents.slice(0, 15).map((inc) => {
                      const incId = inc.id || inc._id;
                      const statusClass = inc.status === 'dispatched' ? 'status-dispatched' : inc.status === 'resolved' ? 'status-resolved' : 'status-reported';

                      return (
                        <div
                          key={incId}
                          className={`incident-care-card ${statusClass}`}
                        >
                          {/* Incident Thumbnail with Fallback */}
                          <div className="incident-thumb-box">
                            {inc.imageUrl ? (
                              <img
                                src={inc.imageUrl}
                                alt="Incident"
                                className="incident-thumb-img"
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                  if (e.currentTarget.nextElementSibling) {
                                    e.currentTarget.nextElementSibling.style.display = 'flex';
                                  }
                                }}
                              />
                            ) : null}
                            <div
                              style={{
                                display: inc.imageUrl ? 'none' : 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 3,
                                width: '100%',
                                height: '100%',
                                background: '#f8fafc',
                                color: '#64748b',
                              }}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 24, color: 'var(--primary)' }}>
                                {inc.emergencyType === 'road_accident' ? 'car_crash' : inc.emergencyType === 'fire' ? 'local_fire_department' : 'local_hospital'}
                              </span>
                              <span style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3 }}>Incident</span>
                            </div>
                          </div>

                          {/* Incident Details */}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                              <span style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--on-surface)', letterSpacing: '0.01em' }}>
                                {inc.emergencyType?.replace(/_/g, ' ').toUpperCase()}
                              </span>
                              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                {inc.createdAt ? new Date(inc.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                              </span>
                            </div>

                            <div style={{ fontSize: 12.5, color: 'var(--on-surface-variant)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span className="material-symbols-outlined" style={{ fontSize: 15, color: '#64748b' }}>place</span>
                              <span>{inc.address || `${inc.latitude}, ${inc.longitude}`}</span>
                            </div>

                            {inc.description ? (
                              <div style={{ fontSize: 12, color: '#475569', fontStyle: 'italic', marginTop: 4, background: '#f8fafc', padding: '5px 10px', borderRadius: 4, borderLeft: '3px solid #cbd5e1' }}>
                                "{inc.description}"
                              </div>
                            ) : null}

                            {inc.ambulanceVehicle && (
                              <div style={{ fontSize: 12, color: '#0369a1', fontWeight: 600, marginTop: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>directions_car</span>
                                Assigned: {inc.ambulanceVehicle} ({inc.assignedHospitalName})
                              </div>
                            )}

                            {/* Clean Neutral Metadata Row */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8, paddingTop: 6, borderTop: '1px solid #f1f5f9', fontSize: 12, color: '#64748b' }}>
                              <span>Status: <strong style={{ color: '#334155', fontWeight: 600, textTransform: 'capitalize' }}>{inc.status}</strong></span>
                              {inc.severity && (
                                <>
                                  <span style={{ color: '#cbd5e1' }}>•</span>
                                  <span>Priority: <strong style={{ color: '#334155', fontWeight: 600, textTransform: 'capitalize' }}>{inc.severity}</strong></span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Action Toolbar */}
                          <div style={{ display: 'flex', gap: 6, flexDirection: 'column', flexShrink: 0 }}>
                            {inc.status !== 'resolved' && inc.status !== 'dispatched' && (
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() => handleDispatchToIncident(inc)}
                              >
                                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>send</span>
                                Dispatch Unit
                              </button>
                            )}
                            {inc.status === 'dispatched' && (
                              <button
                                className="btn btn-sm"
                                style={{ background: '#ecfdf5', color: '#166534', border: '1px solid #bbf7d0', fontWeight: 600 }}
                                onClick={() => handleResolveIncident(inc)}
                              >
                                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>check_circle</span>
                                Mark Resolved
                              </button>
                            )}
                            <a
                              href={`https://www.google.com/maps/dir/?api=1&destination=${inc.latitude},${inc.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-outline btn-sm"
                              style={{ textAlign: 'center' }}
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 15 }}>map</span>
                              Open Map
                            </a>
                            <button
                              className="btn btn-outline btn-sm"
                              style={{ color: '#64748b', borderColor: '#e2e8f0', background: 'transparent' }}
                              onClick={() => handleDeleteIncident(inc)}
                              title="Delete live report"
                            >
                              <span className="material-symbols-outlined" style={{ fontSize: 15 }}>delete</span>
                              Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Active Emergency Assignments Panel */}
              {dispatchedAmbulances.length > 0 && (
                <div className="panel-white-card" style={{ marginBottom: 20 }}>
                  <div className="panel-title-bar" style={{ paddingBottom: 12, borderBottom: '1px solid var(--outline-light)', marginBottom: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{
                        width: 36,
                        height: 36,
                        borderRadius: 8,
                        background: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#1d4ed8',
                      }}>
                        <span className="material-symbols-outlined fill" style={{ fontSize: 20 }}>local_shipping</span>
                      </div>
                      <div>
                        <h3 className="panel-heading" style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--on-surface)' }}>
                          Active Dispatches ({dispatchedAmbulances.length})
                        </h3>
                        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
                          Units currently responding or transporting patients
                        </p>
                      </div>
                    </div>
                    <span className="chip chip-navy">Live En Route</span>
                  </div>

                  <div>
                    {dispatchedAmbulances.map((a) => (
                      <div className="fleet-row-item" key={a.id} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 'var(--radius-md)', padding: 14, marginBottom: 10 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className="fleet-vehicle-tag" style={{ background: 'var(--primary)', color: '#fff' }}>{a.vehicle}</span>
                            <span className="chip chip-amber" style={{ textTransform: 'uppercase', fontSize: 10.5 }}>{a.status}</span>
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--on-surface)', marginTop: 4 }}>
                            Patient: {a.patientName || 'Emergency Patient'}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--on-surface-variant)' }}>
                            Pickup Location: <b>{a.pickup || 'Emergency Site'}</b> {a.eta ? `· ETA: ${a.eta}` : ''}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--on-surface-variant)', marginTop: 2 }}>
                            Driver: <b>{a.driver}</b> · Phone: <a href={`tel:${a.driverPhone}`} style={{ color: 'var(--primary)', fontWeight: 600 }}>{a.driverPhone}</a>
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => handleUpdateAmbulanceStatus(a.id, a.vehicle, 'available')}
                          >
                            Mark Returned / Standby
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* All Registered Fleet Vehicles */}
              <div className="panel-white-card">
                <div className="panel-title-bar">
                  <h3 className="panel-heading">Authorized Ambulance Fleet ({ambulanceList.length} Vehicles)</h3>
                  <span className="chip chip-green">MongoDB Backed</span>
                </div>

                <div>
                  {ambulanceList.map((a) => {
                    const isDisp = ['dispatched', 'en_route', 'arrived', 'transporting', 'at_hospital'].includes(a.status);
                    const isMaint = a.status === 'maintenance';

                    return (
                      <div className="fleet-row-item" key={a.id}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className="fleet-vehicle-tag">{a.vehicle}</span>
                            <span className={`chip ${isDisp ? 'chip-red' : isMaint ? 'chip-amber' : 'chip-green'}`} style={{ textTransform: 'uppercase' }}>
                              {a.status}
                            </span>
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--on-surface-variant)', marginTop: 4 }}>
                            Driver: <b>{a.driver || 'Assigned Driver'}</b> · Phone: <a href={`tel:${a.driverPhone}`} style={{ color: 'var(--primary)', fontWeight: 600 }}>{a.driverPhone || 'Not recorded'}</a>
                          </div>
                          {isDisp && a.pickup && (
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--emergency-red)', marginTop: 2 }}>
                              En route to {a.pickup} {a.patientName ? `(${a.patientName})` : ''}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {/* Quick Status Toggles */}
                          {isDisp ? (
                            <button
                              className="btn btn-outline btn-sm"
                              onClick={() => handleUpdateAmbulanceStatus(a.id, a.vehicle, 'available')}
                            >
                              Release to Standby
                            </button>
                          ) : isMaint ? (
                            <button
                              className="btn btn-outline btn-sm"
                              onClick={() => handleUpdateAmbulanceStatus(a.id, a.vehicle, 'available')}
                            >
                              Mark Operational
                            </button>
                          ) : (
                            <>
                              <button
                                className="btn btn-outline btn-sm"
                                onClick={() => handleUpdateAmbulanceStatus(a.id, a.vehicle, 'maintenance')}
                                title="Set maintenance mode"
                              >
                                Maintenance
                              </button>
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() => {
                                  setSelectedAmbulanceForDispatch(a.id);
                                  setShowDispatchModal(true);
                                }}
                              >
                                Dispatch
                              </button>
                            </>
                          )}

                          {/* Edit Vehicle */}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 32, height: 32 }}
                            title="Edit Vehicle & Driver"
                            onClick={() => {
                              setShowEditAmbulanceModal(a);
                              setEditVehicleNumber(a.vehicle);
                              setEditDriverName(a.driver || '');
                              setEditDriverPhone(a.driverPhone || '');
                            }}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>edit</span>
                          </button>

                          {/* Delete Vehicle */}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 32, height: 32, color: 'var(--emergency-red)' }}
                            title="Decommission Vehicle"
                            onClick={() => handleDeleteAmbulance(a.id, a.vehicle)}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: 17 }}>delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {!ambulanceList.length && (
                    <div style={{ textAlign: 'center', padding: 40, color: 'var(--on-surface-variant)' }}>
                      <span className="material-symbols-outlined" style={{ fontSize: 36 }}>airport_shuttle</span>
                      <p style={{ marginTop: 8 }}>No ambulance vehicles currently registered for this hospital.</p>
                      <button className="btn btn-primary btn-sm" style={{ marginTop: 10 }} onClick={() => setShowAddAmbulanceModal(true)}>
                        + Register First Ambulance
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              VIEW 5: CLINICAL DEPARTMENTS DIRECTORY
             ══════════════════════════════════════════════════════════════════ */}
          {activeNav === 'departments' && (
            <>
              <div className="page-heading-block">
                <div>
                  <h1 className="page-title">Hospital Department Directory</h1>
                  <p className="page-subtitle">Active clinical wings and specialty divisions at {hospital.name}.</p>
                </div>
              </div>

              <div className="panel-white-card">
                <div className="panel-title-bar">
                  <h3 className="panel-heading">Active Clinical Departments ({(hospital.departments || []).length})</h3>
                  <span className="chip chip-green">Live in MongoDB</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16, marginBottom: 24 }}>
                  {(hospital.departments || []).map((dept) => (
                    <div
                      key={dept}
                      style={{
                        padding: 18,
                        background: 'var(--background)',
                        borderRadius: 'var(--radius-lg)',
                        border: '1px solid var(--outline-variant)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--primary)' }}>{dept}</div>
                        <div style={{ fontSize: 12, color: 'var(--on-surface-variant)', marginTop: 4 }}>
                          Operational Clinical Division · 24×7 Emergency Integration
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 28, height: 28, color: 'var(--emergency-red)' }}
                        onClick={() => handleRemoveDepartment(dept)}
                        title={`Remove ${dept} department`}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>delete</span>
                      </button>
                    </div>
                  ))}
                  {(!hospital.departments || hospital.departments.length === 0) && (
                    <div style={{ gridColumn: '1 / -1', padding: 24, textAlign: 'center', color: 'var(--on-surface-variant)' }}>
                      No clinical departments currently listed. Add a department below.
                    </div>
                  )}
                </div>

                {/* Add Department Form */}
                <div style={{ display: 'flex', gap: 10, maxWidth: 460 }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="New department name (e.g. Orthopedics, Cardiology)..."
                    value={newDepartmentName}
                    onChange={(e) => setNewDepartmentName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleAddDepartment(); }}
                  />
                  <button type="button" className="btn btn-primary" onClick={handleAddDepartment}>
                    + Add Department
                  </button>
                </div>
              </div>
            </>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              VIEW 6: HOSPITAL PROFILE & OPERATIONAL SETTINGS
             ══════════════════════════════════════════════════════════════════ */}
          {activeNav === 'profile' && (
            <>
              <div className="page-heading-block">
                <div>
                  <h1 className="page-title">Hospital Profile & Operational Settings</h1>
                  <p className="page-subtitle">Configure hospital metadata, emergency hotlines, and public facility details.</p>
                </div>
              </div>

              <div className="panel-white-card">
                <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--on-surface-variant)' }}>
                        HOSPITAL NAME
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={profileForm.name}
                        onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                        required
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--on-surface-variant)' }}>
                        FACILITY TYPE
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={profileForm.type}
                        onChange={(e) => setProfileForm({ ...profileForm, type: e.target.value })}
                        placeholder="e.g. Community Health Center (CHC), District Hospital..."
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--on-surface-variant)' }}>
                        OFFICIAL CONTACT PHONE
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={profileForm.phone}
                        onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                        placeholder="+91 6112 223344"
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--on-surface-variant)' }}>
                        24×7 EMERGENCY HELPLINE
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={profileForm.emergencyHelpline}
                        onChange={(e) => setProfileForm({ ...profileForm, emergencyHelpline: e.target.value })}
                        placeholder="108 or +91 9431 777701"
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--on-surface-variant)' }}>
                        NODAL OFFICER / MEDICAL SUPERINTENDENT
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={profileForm.nodalOfficer}
                        onChange={(e) => setProfileForm({ ...profileForm, nodalOfficer: e.target.value })}
                        placeholder="Dr. Rajesh Sinha (CMO)"
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--on-surface-variant)' }}>
                        OPERATING HOURS
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={profileForm.operatingHours}
                        onChange={(e) => setProfileForm({ ...profileForm, operatingHours: e.target.value })}
                        placeholder="24x7 Emergency & Inpatient Services"
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--on-surface-variant)' }}>
                      FULL PHYSICAL ADDRESS
                    </label>
                    <textarea
                      className="form-input"
                      rows={2}
                      value={profileForm.address}
                      onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                      placeholder="Street, Town, District, State, Pincode"
                    />
                  </div>

                  {/* Interactive Map Coordinates Action */}
                  <div style={{ padding: 14, background: 'var(--surface-dim)', borderRadius: 'var(--radius-md)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--on-surface)' }}>Map Coordinates & Geolocation</div>
                      <div style={{ fontSize: 12, color: 'var(--on-surface-variant)' }}>
                        {hospitalLocation.latitude && hospitalLocation.longitude
                          ? `Latitude: ${hospitalLocation.latitude.toFixed(6)}, Longitude: ${hospitalLocation.longitude.toFixed(6)}`
                          : 'Coordinates not set yet'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setShowLocationPicker(true)}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 16, marginRight: 6 }}>location_on</span>
                      Update on Interactive Map
                    </button>
                  </div>

                  {/* Emergency Acceptance Live Switch */}
                  <div style={{ padding: 16, border: '1px solid var(--outline-variant)', borderRadius: 'var(--radius-md)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--on-surface)' }}>
                        Emergency Trauma Reception Status
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--on-surface-variant)', marginTop: 2 }}>
                        When active, patients and the AI assistant can see this facility as ready to receive emergency and 108 cases.
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`btn btn-sm ${profileForm.acceptingEmergency ? 'btn-primary' : 'btn-outline'}`}
                      style={{ borderColor: profileForm.acceptingEmergency ? 'transparent' : 'var(--outline-variant)' }}
                      onClick={handleToggleEmergencyAcceptance}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                        {profileForm.acceptingEmergency ? 'check_circle' : 'pause_circle'}
                      </span>
                      {profileForm.acceptingEmergency ? 'Accepting Emergencies' : 'Emergency Reception Paused'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                    <button type="submit" className="btn btn-primary" style={{ padding: '9px 24px' }}>
                      Save Profile Changes
                    </button>
                  </div>
                </form>
              </div>
            </>
          )}
        </main>
      </div>

      {/* ── Toast Alert ── */}
      {toastMsg && (
        <div className="toast-container">
          <div className="toast-pill">
            <span className="material-symbols-outlined" style={{ fontSize: 18, color: '#86efac' }}>check_circle</span>
            <span>{toastMsg}</span>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════
          MODALS
         ══════════════════════════════════════════════════════════════════ */}

      {/* 1. Register New Ambulance Modal */}
      {showAddAmbulanceModal && (
        <div className="modal-backdrop" style={{ zIndex: 1200 }}>
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Register New Ambulance Vehicle</h3>
              <button type="button" className="icon-btn" onClick={() => setShowAddAmbulanceModal(false)}>
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleAddAmbulance} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  VEHICLE REGISTRATION NUMBER *
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. BR-31-AB-1042"
                  value={newVehicleNumber}
                  onChange={(e) => setNewVehicleNumber(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  PRIMARY DRIVER NAME
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Ram Prasad"
                  value={newDriverName}
                  onChange={(e) => setNewDriverName(e.target.value)}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  DRIVER CONTACT PHONE
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. +91 9431 777701"
                  value={newDriverPhone}
                  onChange={(e) => setNewDriverPhone(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowAddAmbulanceModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Register Vehicle
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Edit Ambulance Details Modal */}
      {showEditAmbulanceModal && (
        <div className="modal-backdrop" style={{ zIndex: 1200 }}>
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Edit Ambulance Details</h3>
              <button type="button" className="icon-btn" onClick={() => setShowEditAmbulanceModal(null)}>
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleEditAmbulanceSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  VEHICLE REGISTRATION NUMBER
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={editVehicleNumber}
                  onChange={(e) => setEditVehicleNumber(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  DRIVER NAME
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={editDriverName}
                  onChange={(e) => setEditDriverName(e.target.value)}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  DRIVER CONTACT PHONE
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={editDriverPhone}
                  onChange={(e) => setEditDriverPhone(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowEditAmbulanceModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Emergency 108 Dispatch Modal */}
      {showDispatchModal && (
        <div className="modal-backdrop" style={{ zIndex: 1200 }}>
          <div className="modal-card" style={{ maxWidth: 520 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 24, color: 'var(--emergency-red)' }}>
                  emergency
                </span>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Dispatch Emergency 108 Ambulance</h3>
              </div>
              <button type="button" className="icon-btn" onClick={() => setShowDispatchModal(false)}>
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleEmergencyDispatch} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  SELECT AVAILABLE VEHICLE
                </label>
                <select
                  className="form-input"
                  value={selectedAmbulanceForDispatch}
                  onChange={(e) => setSelectedAmbulanceForDispatch(e.target.value)}
                >
                  <option value="">First Available Standby Ambulance</option>
                  {availableAmbulances.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.vehicle} — Driver: {a.driver || 'Assigned'} ({a.driverPhone})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  EMERGENCY PICKUP LOCATION *
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Ramnagar Village Chowk / Sector 4 Primary School"
                  value={dispatchPickup}
                  onChange={(e) => setDispatchPickup(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                    PATIENT NAME (OPTIONAL)
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Patient Name"
                    value={dispatchPatientName}
                    onChange={(e) => setDispatchPatientName(e.target.value)}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                    TRIAGE URGENCY
                  </label>
                  <select
                    className="form-input"
                    value={dispatchUrgency}
                    onChange={(e) => setDispatchUrgency(e.target.value)}
                  >
                    <option value="emergency">🚨 Critical Emergency / Trauma</option>
                    <option value="high">Priority Urgent Transfer</option>
                    <option value="routine">Routine Transport</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  DISPATCH NOTES / CLINICAL CONTEXT
                </label>
                <textarea
                  className="form-input"
                  rows={2}
                  placeholder="e.g. Severe blood loss, oxygen cylinder required..."
                  value={dispatchNotes}
                  onChange={(e) => setDispatchNotes(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowDispatchModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 18 }}>send</span>
                  Confirm & Dispatch 108
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. Accept Referral Modal */}
      {showAcceptReferralModal && (
        <div className="modal-backdrop" style={{ zIndex: 1200 }}>
          <div className="modal-card" style={{ maxWidth: 500 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Accept Referral & Assign Ward</h3>
                <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--on-surface-variant)' }}>
                  Patient: <b>{showAcceptReferralModal.patientName}</b> · Dr. {showAcceptReferralModal.referringDoctor}
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setShowAcceptReferralModal(null)}>
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleConfirmAcceptReferral} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  ASSIGNED WARD & BED NUMBER *
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. General Ward - Bed 04 / ICU Bed 02"
                  value={assignedBedInput}
                  onChange={(e) => setAssignedBedInput(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  RECEIVING CLINICAL DEPARTMENT
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={assignedDeptInput}
                  onChange={(e) => setAssignedDeptInput(e.target.value)}
                  placeholder="e.g. General Medicine, Emergency Trauma..."
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4, color: 'var(--on-surface-variant)' }}>
                  TRIAGE & ADMISSION INSTRUCTIONS
                </label>
                <textarea
                  className="form-input"
                  rows={2}
                  placeholder="e.g. Patient arriving via 108. Direct immediately to triage bay..."
                  value={referralResponseNotes}
                  onChange={(e) => setReferralResponseNotes(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowAcceptReferralModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Confirm Admission & Reserve Bed
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Hospital Location Picker Modal */}
      <HospitalLocationPickerModal
        isOpen={showLocationPicker}
        onClose={() => setShowLocationPicker(false)}
        hospitalId={hospital.id}
        initialLocation={{
          latitude: hospitalLocation.latitude ?? hospital.latitude,
          longitude: hospitalLocation.longitude ?? hospital.longitude,
          address: hospitalLocation.address || hospital.address,
        }}
        onLocationSaved={(saved) => {
          setHospitalLocation(saved);
          showToast(`Hospital map coordinates saved: ${saved.address || 'Updated'}`);
          hospitals.reload?.();
        }}
      />
    </div>
  );
}
