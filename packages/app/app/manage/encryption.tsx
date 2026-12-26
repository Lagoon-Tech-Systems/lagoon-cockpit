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
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../../src/lib/api';
import { COLORS, RADIUS, SPACING, FONT, SHADOW } from '../../src/theme/tokens';
import { GlassCard } from '../../src/components/ui/GlassCard';
import { FeatureGate } from '../../src/edition/FeatureGate';
import { sanitizeErrorMessage } from '../../src/lib/errors';

/* ---------- Types ---------- */

interface RotationEntry {
  id: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  algorithm: string;
  started_at: string;
  initiated_by: string | null;
  notes: string | null;
}

interface EncryptionStatus {
  sqlcipher_available: boolean;
  algorithm: string;
  last_rotation: RotationEntry | null;
}

interface RotationsResponse {
  rotations: RotationEntry[];
}

/* ---------- Constants ---------- */

const ENT_API = '/api/ext/cockpit-enterprise';

const ROTATION_STATES: Record<RotationEntry['status'], string> = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Completed',
  failed: 'Failed',
};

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

/* ---------- Helpers ---------- */

function formatDateTime(timestamp: string): string {
  // The API sends UTC without a zone, which `new Date` would read as local time.
  return new Date(`${timestamp.replace(' ', 'T')}Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/* ---------- Screen ---------- */

function EncryptionContent() {
  const [status, setStatus] = useState<EncryptionStatus | null>(null);
  const [rotations, setRotations] = useState<RotationEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);

  const fetchAll = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError(null);
    try {
      const [statusRes, rotRes] = await Promise.all([
        apiFetch<EncryptionStatus>(`${ENT_API}/encryption/status`),
        apiFetch<RotationsResponse>(`${ENT_API}/encryption/rotations`),
      ]);
      setStatus(statusRes);
      setRotations(rotRes.rotations ?? []);
    } catch (err: unknown) {
      const message = sanitizeErrorMessage(err, 'Failed to load encryption data');
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchAll(false);
    setRefreshing(false);
  };

  const handleRotateKey = () => {
    Alert.alert(
      'Queue Key Rotation',
      'The rotation is recorded now and carried out during the next maintenance window. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Queue',
          style: 'destructive',
          onPress: async () => {
            setRotating(true);
            try {
              await apiFetch(`${ENT_API}/encryption/rotate-key`, { method: 'POST' });
              await fetchAll(false);
            } catch (err: unknown) {
              const message = sanitizeErrorMessage(err, 'Failed to rotate key');
              Alert.alert('Error', message);
            } finally {
              setRotating(false);
            }
          },
        },
      ]
    );
  };

  /* ---------- Render ---------- */

  if (loading && !refreshing) {
    return (
      <View style={styles.container}>
        <View style={{ padding: SPACING.lg }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.skeletonCard}>
              <View style={{ backgroundColor: COLORS.border, width: 180, height: 16, borderRadius: 4 }} />
              <View style={{ backgroundColor: COLORS.border, width: 100, height: 28, borderRadius: 4, marginTop: SPACING.md }} />
              <View style={{ backgroundColor: COLORS.border, width: '100%', height: 6, borderRadius: 3, marginTop: SPACING.md }} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (!loading && error) {
    return (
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
            <TouchableOpacity style={styles.retryBtn} onPress={() => fetchAll()}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        </GlassCard>
      </View>
    );
  }

  return (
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
      {/* Status Card */}
      {status && (
        <FadeSlideIn delay={0}>
          <GlassCard style={styles.sectionCard} elevated>
            <Text style={styles.sectionTitle}>Encryption Status</Text>

            <View style={styles.statusHeader}>
              <View style={[
                styles.statusIndicator,
                { backgroundColor: status.sqlcipher_available ? COLORS.green + '20' : COLORS.red + '20' },
              ]}>
                <Ionicons
                  name={status.sqlcipher_available ? 'shield-checkmark' : 'shield-outline'}
                  size={32}
                  color={status.sqlcipher_available ? COLORS.green : COLORS.red}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[
                  styles.statusText,
                  { color: status.sqlcipher_available ? COLORS.green : COLORS.red },
                ]}>
                  {status.sqlcipher_available ? 'Encryption Active' : 'Encryption Disabled'}
                </Text>
                <Text style={styles.algorithmText}>{status.algorithm}</Text>
              </View>
            </View>

            {status.last_rotation && (
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Last Rotation</Text>
                <Text style={styles.configValue}>
                  {formatDateTime(status.last_rotation.started_at)} ({ROTATION_STATES[status.last_rotation.status].toLowerCase()})
                </Text>
              </View>
            )}
          </GlassCard>
        </FadeSlideIn>
      )}

      {/* Rotate Key Button */}
      <FadeSlideIn delay={150}>
        <TouchableOpacity
          style={styles.rotateBtn}
          onPress={handleRotateKey}
          disabled={rotating}
          activeOpacity={0.8}
        >
          {rotating ? (
            <ActivityIndicator size="small" color={COLORS.buttonPrimaryText} />
          ) : (
            <Ionicons name="refresh" size={20} color={COLORS.buttonPrimaryText} />
          )}
          <Text style={styles.rotateBtnText}>
            {rotating ? 'Queuing...' : 'Queue Key Rotation'}
          </Text>
        </TouchableOpacity>
      </FadeSlideIn>

      {/* Rotation History */}
      <FadeSlideIn delay={200}>
        <GlassCard style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Rotation History</Text>
            <View style={[styles.countBadge, rotations.length > 0 && { backgroundColor: COLORS.blue + '20' }]}>
              <Text style={[styles.countBadgeText, rotations.length > 0 && { color: COLORS.blue }]}>
                {rotations.length}
              </Text>
            </View>
          </View>

          {rotations.length === 0 ? (
            <View style={styles.emptySection}>
              <Ionicons name="key-outline" size={32} color={COLORS.textTertiary} />
              <Text style={styles.emptySessionText}>No rotation history</Text>
            </View>
          ) : (
            rotations.map((rotation, index) => (
              <View key={rotation.id} style={[styles.rotationItem, index < rotations.length - 1 && styles.rotationItemBorder]}>
                <View style={styles.rotationHeader}>
                  <Ionicons name="key-outline" size={16} color={COLORS.indigo} />
                  <Text style={styles.rotationKeyId} numberOfLines={1}>
                    {ROTATION_STATES[rotation.status]}
                  </Text>
                </View>
                <View style={styles.rotationDetails}>
                  <Text style={styles.rotationAlgorithm}>{rotation.algorithm}</Text>
                  <Text style={styles.rotationTime}>{formatDateTime(rotation.started_at)}</Text>
                </View>
                {rotation.initiated_by && (
                  <Text style={styles.rotationBy}>by {rotation.initiated_by}</Text>
                )}
                {rotation.notes && <Text style={styles.rotationBy}>{rotation.notes}</Text>}
              </View>
            ))
          )}
        </GlassCard>
      </FadeSlideIn>
    </ScrollView>
  );
}

export default function EncryptionScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Encryption at Rest', headerBackTitle: 'Manage' }} />
      <FeatureGate feature="encryption_at_rest">
        <EncryptionContent />
      </FeatureGate>
    </>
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
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },

  /* Status header */
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    marginBottom: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  statusIndicator: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  algorithmText: {
    color: COLORS.textTertiary,
    fontSize: 13,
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

  /* Switch row */

  /* Rotate button */
  rotateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.indigo,
    paddingVertical: 14,
    borderRadius: RADIUS.lg,
    marginBottom: SPACING.md,
    ...SHADOW.card,
  },
  rotateBtnText: {
    color: COLORS.buttonPrimaryText,
    fontSize: 16,
    fontWeight: '700',
  },

  /* Count badge */
  countBadge: {
    backgroundColor: COLORS.border,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
  },
  countBadgeText: {
    color: COLORS.textTertiary,
    fontSize: 12,
    fontWeight: '700',
  },

  /* Rotation items */
  emptySection: {
    alignItems: 'center',
    paddingVertical: SPACING.xxl,
    gap: SPACING.sm,
  },
  emptySessionText: {
    color: COLORS.textTertiary,
    fontSize: 13,
  },
  rotationItem: {
    paddingVertical: SPACING.md,
  },
  rotationItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  rotationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: 4,
  },
  rotationKeyId: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  rotationDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginLeft: 24,
  },
  rotationAlgorithm: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  rotationTime: {
    color: COLORS.textTertiary,
    fontSize: 11,
  },
  rotationBy: {
    color: COLORS.textTertiary,
    fontSize: 11,
    marginLeft: 24,
    marginTop: 2,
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
    paddingVertical: 60,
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
