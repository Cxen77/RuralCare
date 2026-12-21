import React from 'react';
import { Text, StyleSheet, TouchableOpacity, View } from 'react-native';
import { LayoutGrid, Users, AlertTriangle, FileText, User } from 'lucide-react-native';
import { Colors } from '../constants/theme';

export type DoctorTab = 'today' | 'patients' | 'consult' | 'rx' | 'emergencies' | 'profile';

interface BottomTabBarProps {
  activeTab: DoctorTab;
  onTabChange: (tab: DoctorTab) => void;
}

const TABS: {
  id: DoctorTab;
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
}[] = [
  { id: 'today', label: 'Today', Icon: LayoutGrid },
  { id: 'patients', label: 'Patients', Icon: Users },
  { id: 'emergencies', label: 'Emergency', Icon: AlertTriangle },
  { id: 'rx', label: 'Rx', Icon: FileText },
  { id: 'profile', label: 'Profile', Icon: User },
];

export const BottomTabBar: React.FC<BottomTabBarProps> = ({ activeTab, onTabChange }) => {
  return (
    <View style={styles.container}>
      {TABS.map(({ id, label, Icon }) => {
        const isActive = activeTab === id || (id === 'patients' && activeTab === 'consult');
        return (
          <TouchableOpacity
            key={id}
            style={styles.tabItem}
            onPress={() => onTabChange(id)}
            activeOpacity={0.65}
          >
            <Icon
              size={21}
              color={isActive ? Colors.primary : '#64748B'}
              strokeWidth={isActive ? 2.2 : 1.75}
            />
            <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    height: 62,
    backgroundColor: Colors.surfaceContainerLowest,
    borderTopWidth: 1,
    borderTopColor: Colors.outlineLight,
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingBottom: 4,
    paddingTop: 6,
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    gap: 3,
  },
  tabLabel: {
    fontSize: 10.5,
    color: '#64748B',
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  tabLabelActive: {
    color: Colors.primary,
    fontWeight: '600',
  },
});
