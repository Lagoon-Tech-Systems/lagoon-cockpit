import { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../../src/lib/api';
import { sanitizeErrorMessage } from '../../src/lib/errors';
import { COLORS, RADIUS, SPACING, FONT, SHADOW } from '../../src/theme/tokens';
import { GlassCard } from '../../src/components/ui/GlassCard';
import { FeatureGate } from '../../src/edition/FeatureGate';

/* ---------- Types ---------- */

interface IpRule {
  id: string;
  cidr: string;
  label: string | null;
  scope: string;
  scope_id: string | null;
  expires_at: string | null;
}

/* ---------- Constants ---------- */

const ENT_API = '/api/ext/cockpit-enterprise';

/* ---------- Screen ---------- */

function IpAllowlistEditContent() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [label, setLabel] = useState('');
  const [cidr, setCidr] = useState('');
  // Not on the form. An update replaces them, so they go back as they came.
  const [kept, setKept] = useState<Pick<IpRule, 'scope' | 'scope_id' | 'expires_at'> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The rule the form was filled from. Until it is the rule the route names, the
  // screen shows the spinner, so Save never sends one rule's values to another.
  const [filledFrom, setFilledFrom] = useState<string | null>(null);
  const loading = filledFrom !== id;

  const fillForm = useCallback((ruleId: string, res: IpRule) => {
    setCidr(res.cidr);
    setLabel(res.label ?? '');
    setKept({ scope: res.scope, scope_id: res.scope_id, expires_at: res.expires_at });
    setFilledFrom(ruleId);
  }, []);

  const showLoadError = useCallback(
    (err: unknown) => {
      const message = sanitizeErrorMessage(err, 'Failed to load rule');
      Alert.alert('Error', message, [{ text: 'OK', onPress: () => router.back() }]);
    },
    [router],
  );

  // Load the rule the route names. An answer for a rule the route no longer
  // names is dropped, so it cannot fill the form.
  useEffect(() => {
    if (!id) return;
    let current = true;
    apiFetch<IpRule>(`${ENT_API}/ip-allowlist/rules/${id}`).then(
      (res) => {
        if (current) fillForm(id, res);
      },
      (err: unknown) => {
        if (current) showLoadError(err);
      },
    );
    return () => {
      current = false;
    };
  }, [id, fillForm, showLoadError]);

  const handleSubmit = async () => {
    if (!id) return;
    setSubmitting(true);
    try {
      await apiFetch(`${ENT_API}/ip-allowlist/rules/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ cidr, label: label.trim(), ...kept }),
      });
      router.back();
    } catch (err: unknown) {
      const message = sanitizeErrorMessage(err, 'Failed to update rule');
      Alert.alert('Error', message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Edit IP Rule', headerBackTitle: 'Back' }} />
        <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
          <ActivityIndicator size="large" color={COLORS.blue} />
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Edit IP Rule', headerBackTitle: 'Back' }} />

      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={90}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* CIDR (read-only) */}
          <GlassCard style={styles.section}>
            <Text style={styles.fieldLabel}>CIDR Range</Text>
            <Text style={styles.fieldHint}>CIDR cannot be changed — delete and recreate for a new range</Text>
            <View style={styles.readOnlyField}>
              <Text style={styles.readOnlyText}>{cidr}</Text>
            </View>
          </GlassCard>

          {/* Label */}
          <GlassCard style={styles.section}>
            <Text style={styles.fieldLabel}>Label</Text>
            <Text style={styles.fieldHint}>A friendly name for this rule</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g. Office VPN, Production cluster"
              placeholderTextColor={COLORS.textTertiary}
              value={label}
              onChangeText={setLabel}
              maxLength={200}
            />
          </GlassCard>

          {/* Submit Button */}
          <TouchableOpacity
            style={styles.submitBtn}
            onPress={handleSubmit}
            disabled={submitting}
            activeOpacity={0.8}
          >
            {submitting ? (
              <Text style={styles.submitBtnText}>Saving...</Text>
            ) : (
              <>
                <Ionicons name="checkmark-circle-outline" size={20} color={COLORS.buttonPrimaryText} />
                <Text style={styles.submitBtnText}>Save Changes</Text>
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
}

export default function IpAllowlistEditScreen() {
  return (
    <FeatureGate feature="ip_allowlist">
      <IpAllowlistEditContent />
    </FeatureGate>
  );
}

/* ---------- Styles ---------- */

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flex: 1 },
  scrollContent: {
    padding: SPACING.lg,
    paddingBottom: 60,
  },

  /* Sections */
  section: {
    marginBottom: SPACING.lg,
  },
  fieldLabel: {
    ...FONT.label,
    color: COLORS.textSecondary,
    marginBottom: SPACING.sm,
  },
  fieldHint: {
    color: COLORS.textTertiary,
    fontSize: 12,
    marginBottom: SPACING.sm,
  },

  /* Text inputs */
  textInput: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    color: COLORS.textPrimary,
    fontSize: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  /* Read-only field */
  readOnlyField: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    opacity: 0.6,
  },
  readOnlyText: {
    color: COLORS.textSecondary,
    fontSize: 15,
  },

  /* Submit button */
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.blue,
    paddingVertical: 16,
    borderRadius: RADIUS.lg,
    marginTop: SPACING.md,
    ...SHADOW.card,
  },
  submitBtnText: {
    color: COLORS.buttonPrimaryText,
    fontSize: 17,
    fontWeight: '700',
  },
});
