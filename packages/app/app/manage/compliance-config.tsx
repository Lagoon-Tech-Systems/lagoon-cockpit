import { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, withDelay, Easing } from 'react-native-reanimated';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../../src/lib/api';
import { COLORS, RADIUS, SPACING, FONT, SHADOW } from '../../src/theme/tokens';
import { GlassCard } from '../../src/components/ui/GlassCard';
import { FeatureGate } from '../../src/edition/FeatureGate';
import { sanitizeErrorMessage } from '../../src/lib/errors';

/* ---------- Types ---------- */

interface ComplianceConfig {
  retention_days: string;
}

/* ---------- Constants ---------- */

const CHAIN_CHECK_SIZE = 10000; // the most the server checks in one call

interface ChainCheck {
  verified: boolean;
  entries_checked: number;
  range?: { from: number; to: number };
  message: string;
}

const ENT_API = '/api/ext/cockpit-enterprise';

/* ---------- Staggered Animation ---------- */

function FadeSlideIn({ delay, children }: { delay: number; children: React.ReactNode }) {
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(16);

  useEffect(() => {
    opacity.value = withDelay(delay, withTiming(1, { duration: 400, easing: Easing.out(Easing.ease) }));
    translateY.value = withDelay(delay, withTiming(0, { duration: 400, easing: Easing.out(Easing.ease) }));
  }, []);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Animated.View style={animStyle}>
      {children}
    </Animated.View>
  );
}

/* ---------- Screen ---------- */

function ComplianceConfigContent() {
  const _router = useRouter();

  const [config, setConfig] = useState<ComplianceConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [applyingRetention, setApplyingRetention] = useState(false);

  const fetchConfig = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ config: ComplianceConfig }>(`${ENT_API}/compliance/config`);
      setConfig(res.config);
    } catch (err: unknown) {
      const message = sanitizeErrorMessage(err, 'Failed to load config');
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchConfig(false);
    setRefreshing(false);
  };

  const handleSetRetention = async (days: number) => {
    setSaving(true);
    try {
      await apiFetch(`${ENT_API}/compliance/config`, {
        method: 'PUT',
        body: JSON.stringify({ retention_days: days }),
      });
      await fetchConfig(false);
    } catch (err: unknown) {
      const message = sanitizeErrorMessage(err, 'Failed to update config');
      Alert.alert('Error', message);
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyChain = async () => {
    setVerifying(true);
    try {
      // The server checks one part of the chain per call, so ask until the end is reached.
      let from = 1;
      let checked = 0;
      for (;;) {
        const res = await apiFetch<ChainCheck>(`${ENT_API}/compliance/verify-chain`, {
          method: 'POST',
          body: JSON.stringify({ from, limit: CHAIN_CHECK_SIZE }),
        });
        if (!res.verified) {
          Alert.alert('Chain Invalid', res.message);
          return;
        }
        checked += res.entries_checked;
        if (res.entries_checked < CHAIN_CHECK_SIZE || !res.range) break;
        from = res.range.to + 1;
      }
      Alert.alert('Chain Verified', `${checked} entries checked.`);
    } catch (err: unknown) {
      const message = sanitizeErrorMessage(err, 'Failed to verify chain');
      Alert.alert('Error', message);
    } finally {
      setVerifying(false);
    }
  };

  const handleApplyRetention = () => {
    Alert.alert(
      'Apply Retention Policy',
      `This will permanently delete all compliance logs older than ${config?.retention_days} days. This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Apply',
          style: 'destructive',
          onPress: async () => {
            setApplyingRetention(true);
            try {
              await apiFetch(`${ENT_API}/compliance/retention`, { method: 'DELETE' });
              Alert.alert('Success', 'Retention policy applied successfully.');
            } catch (err: unknown) {
              const message = sanitizeErrorMessage(err, 'Failed to apply retention policy');
              Alert.alert('Error', message);
            } finally {
              setApplyingRetention(false);
            }
          },
        },
      ]
    );
  };

  /* ---------- Render ---------- */

  if (loading && !refreshing) {
    return (
      <>
        <Stack.Screen options={{ title: 'Compliance Config', headerBackTitle: 'Compliance' }} />
        <View style={styles.container}>
          <View style={{ padding: SPACING.lg }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.skeletonCard}>
                <View style={{ backgroundColor: COLORS.border, width: 180, height: 16, borderRadius: 4 }} />
                <View style={{ backgroundColor: COLORS.border, width: 100, height: 28, borderRadius: 4, marginTop: SPACING.md }} />
              </View>
            ))}
          </View>
        </View>
      </>
    );
  }

  if (!loading && error) {
    return (
      <>
        <Stack.Screen options={{ title: 'Compliance Config', headerBackTitle: 'Compliance' }} />
        <View style={styles.container}>
          <GlassCard style={styles.errorCard}>
            <View style={styles.centerContainer}>
              <Ionicons
                name="warning"
                size={48}
                color={COLORS.yellow}
                style={{ marginBottom: SPACING.lg }}
              />
              <Text style={styles.errorTitle}>Failed to Load</Text>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={() => fetchConfig()}>
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </View>
          </GlassCard>
        </View>
      </>
    );
  }

  if (!config) return null;

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Compliance Config',
          headerBackTitle: 'Compliance',
        }}
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.blue}
            colors={[COLORS.blue]}
            progressBackgroundColor={COLORS.card}
          />
        }
      >
        {/* Retention */}
        <FadeSlideIn delay={0}>
          <GlassCard style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Retention Policy</Text>

            <View style={styles.configRow}>
              <Text style={styles.configLabel}>Retention Days</Text>
              <Text style={styles.configValue}>{config.retention_days} days</Text>
            </View>

            <View style={styles.retentionButtons}>
              {[30, 60, 90, 180, 365].map((days) => (
                <TouchableOpacity
                  key={days}
                  style={[
                    styles.retentionBtn,
                    Number(config.retention_days) === days && styles.retentionBtnActive,
                  ]}
                  onPress={() => handleSetRetention(days)}
                  disabled={saving}
                >
                  <Text style={[
                    styles.retentionBtnText,
                    Number(config.retention_days) === days && styles.retentionBtnTextActive,
                  ]}>
                    {days}d
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </GlassCard>
        </FadeSlideIn>

        {/* Actions */}
        <FadeSlideIn delay={200}>
          <TouchableOpacity
            style={styles.verifyBtn}
            onPress={handleVerifyChain}
            disabled={verifying}
            activeOpacity={0.8}
          >
            {verifying ? (
              <ActivityIndicator size="small" color={COLORS.buttonPrimaryText} />
            ) : (
              <Ionicons name="shield-checkmark-outline" size={20} color={COLORS.buttonPrimaryText} />
            )}
            <Text style={styles.verifyBtnText}>
              {verifying ? 'Verifying...' : 'Verify Chain Integrity'}
            </Text>
          </TouchableOpacity>
        </FadeSlideIn>

        <FadeSlideIn delay={250}>
          <TouchableOpacity
            style={styles.retentionApplyBtn}
            onPress={handleApplyRetention}
            disabled={applyingRetention}
            activeOpacity={0.8}
          >
            <Ionicons name="trash-outline" size={18} color={COLORS.red} />
            <Text style={styles.retentionApplyBtnText}>
              {applyingRetention ? 'Applying...' : 'Apply Retention Policy'}
            </Text>
          </TouchableOpacity>
        </FadeSlideIn>
      </ScrollView>
    </>
  );
}

export default function ComplianceConfigScreen() {
  return (
    <FeatureGate feature="compliance_logging">
      <ComplianceConfigContent />
    </FeatureGate>
  );
}

/* ---------- Styles ---------- */

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scrollContent: { padding: SPACING.lg, paddingBottom: 100 },

  /* Section card */
  sectionCard: {
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    ...FONT.heading,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },

  /* Config rows */
  configRow: {
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  configLabel: {
    color: COLORS.textTertiary,
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4,
  },
  configValue: {
    color: COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 18,
  },

  /* Retention buttons */
  retentionButtons: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    flexWrap: 'wrap',
  },
  retentionBtn: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  retentionBtnActive: {
    backgroundColor: COLORS.blue + '15',
    borderColor: COLORS.blue,
  },
  retentionBtnText: {
    color: COLORS.textTertiary,
    fontSize: 14,
    fontWeight: '600',
  },
  retentionBtnTextActive: {
    color: COLORS.blue,
  },

  /* Verify button */
  verifyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.blue,
    paddingVertical: 14,
    borderRadius: RADIUS.lg,
    marginBottom: SPACING.md,
    ...SHADOW.card,
  },
  verifyBtnText: {
    color: COLORS.buttonPrimaryText,
    fontSize: 16,
    fontWeight: '700',
  },

  /* Retention apply button */
  retentionApplyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACING.xl,
  },
  retentionApplyBtnText: {
    color: COLORS.red,
    fontSize: 14,
    fontWeight: '600',
  },

  /* Skeleton */
  skeletonCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: 14,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  /* Error / Center */
  errorCard: {
    marginHorizontal: SPACING.lg,
    marginTop: 60,
  },
  centerContainer: {
    alignItems: 'center',
    paddingHorizontal: SPACING.xxl,
  },
  errorTitle: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  errorText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: SPACING.xl,
  },
  retryBtn: {
    backgroundColor: COLORS.border,
    paddingHorizontal: SPACING.xl,
    paddingVertical: 10,
    borderRadius: RADIUS.sm,
  },
  retryText: {
    color: COLORS.blue,
    fontWeight: '600',
    fontSize: 14,
  },
});
