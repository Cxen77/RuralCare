import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Home, Stethoscope, Users, Pill, User } from 'lucide-react-native';
import { Colors } from '../constants/theme';

export type TabType = 'home' | 'triage' | 'doctors' | 'map' | 'meds' | 'profile';

interface BottomTabBarProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
}

export const BottomTabBar: React.FC<BottomTabBarProps> = ({ activeTab, onTabChange }) => {
  const tabs: {
    id: TabType;
    label: string;
    Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  }[] = [
    { id: 'home', label: 'Home', Icon: Home },
    { id: 'triage', label: 'Triage', Icon: Stethoscope },
    { id: 'doctors', label: 'Doctors', Icon: Users },
    { id: 'meds', label: 'Meds', Icon: Pill },
    { id: 'profile', label: 'Profile', Icon: User },
  ];

  return (
    <View style={styles.container}>
      {tabs.map(({ id, label, Icon }) => {
        const isActive = activeTab === id;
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
