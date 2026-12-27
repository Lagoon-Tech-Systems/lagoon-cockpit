import { useState, useEffect } from 'react';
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
import { COLORS, RADIUS, SPACING, FONT, SHADOW } from '../../src/theme/tokens';
import { GlassCard } from '../../src/components/ui/GlassCard';
import { FeatureGate } from '../../src/edition/FeatureGate';
import { sanitizeErrorMessage } from '../../src/lib/errors';

/* ---------- Types ---------- */

interface CustomRole {
  id: string;
  name: string;
  description: string | null;
  priority: number;
  permissions: Record<string, string[]>;
}

/* ---------- Constants ---------- */

const ENT_API = '/api/ext/cockpit-enterprise';

interface PermissionOption {
  label: string;
  resource: string;
  actions: string[];
}

const MANAGE = ['create', 'update', 'delete'];

/** Available permissions — grouped for UI */
const PERMISSION_GROUPS: { group: string; permissions: PermissionOption[] }[] = [
  {
    group: 'Containers',
    permissions: [
      { label: 'View containers', resource: 'containers', actions: ['read'] },
      { label: 'Start/stop/restart containers', resource: 'containers', actions: ['execute'] },
      { label: 'Delete containers', resource: 'containers', actions: ['delete'] },
    ],
  },
  {
    group: 'Monitoring',
    permissions: [
      { label: 'Create and manage alert rules', resource: 'alerts', actions: MANAGE },
      { label: 'Declare and resolve incidents', resource: 'incidents', actions: ['create', 'update'] },
    ],
  },
  {
    group: 'Administration',
    permissions: [
      { label: 'View user list', resource: 'users', actions: ['read'] },
      { label: 'Invite and manage users', resource: 'users', actions: MANAGE },
      { label: 'Create and assign roles', resource: 'roles', actions: MANAGE },
      { label: 'Modify server settings', resource: 'settings', actions: ['update'] },
    ],
  },
  {
    group: 'Integrations',
    permissions: [
      { label: 'Manage webhooks', resource: 'webhooks', actions: MANAGE },
      { label: 'Configure integrations', resource: 'integrations', actions: MANAGE },
      { label: 'Manage SSO providers', resource: 'sso', actions: MANAGE },
    ],
  },
];

/** The "resource:action" pairs one checkbox stands for. */
function pairsOf({ resource, actions }: PermissionOption): string[] {
  return actions.map((action) => `${resource}:${action}`);
}

/** The API takes one entry per resource. */
function groupByResource(pairs: Set<string>) {
  const byResource: Record<string, string[]> = {};
  for (const pair of pairs) {
    const [resource, action] = pair.split(':');
    (byResource[resource] ??= []).push(action);
  }
  return Object.entries(byResource).map(([resource, actions]) => ({ resource, actions }));
}

/* ---------- Screen ---------- */

function RolesCreateContent() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEditing = !!id;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // The form has no priority field; an edit sends back the one the role has.
  const [priority, setPriority] = useState(0);
  const [selectedPermissions, setSelectedPermissions] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(false);

  // Load existing role for edit mode
  useEffect(() => {
    if (!id) return;
    setLoadingExisting(true);
    apiFetch<CustomRole>(`${ENT_API}/roles/${id}`)
      .then((r) => {
        setName(r.name);
        setDescription(r.description ?? '');
        setPriority(r.priority);
        // Pairs no checkbox stands for stay in the set, so saving keeps them.
        setSelectedPermissions(
          new Set(
            Object.entries(r.permissions).flatMap(([resource, actions]) =>
              actions.map((action) => `${resource}:${action}`),
            ),
          ),
        );
      })
      .catch((err: unknown) => {
        const message = sanitizeErrorMessage(err, 'Failed to load role');
        Alert.alert('Error', message);
      })
      .finally(() => setLoadingExisting(false));
  }, [id]);

  const isSelected = (option: PermissionOption) =>
    pairsOf(option).every((pair) => selectedPermissions.has(pair));

  const togglePermission = (option: PermissionOption) => {
    const checked = isSelected(option);
    setSelectedPermissions((prev) => {
      const next = new Set(prev);
      for (const pair of pairsOf(option)) {
        if (checked) {
          next.delete(pair);
        } else {
          next.add(pair);
        }
      }
      return next;
    });
  };

  const selectedCount = PERMISSION_GROUPS.flatMap((g) => g.permissions).filter(isSelected).length;

  const canSubmit = name.trim().length > 0;

  const handleSubmit = async () => {
    if (!canSubmit) return;

    setSubmitting(true);
    try {
      const body: Record<string, unknown> = {
        name: name.trim(),
        priority,
        permissions: groupByResource(selectedPermissions),
      };
      if (description.trim()) body.description = description.trim();

      if (isEditing) {
        await apiFetch(`${ENT_API}/roles/${id}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        await apiFetch(`${ENT_API}/roles`, {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }

      router.back();
    } catch (err: unknown) {
      const message = sanitizeErrorMessage(err, `Failed to ${isEditing ? 'update' : 'create'} role`);
      Alert.alert('Error', message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingExisting) {
    return (
      <>
        <Stack.Screen
          options={{
            title: 'Edit Role',
            headerBackTitle: 'Role',
          }}
        />
        <View style={[styles.container, { alignItems: 'center', justifyContent: 'center' }]}>
          <ActivityIndicator size="large" color={COLORS.blue} />
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: isEditing ? 'Edit Role' : 'Create Role',
          headerBackTitle: isEditing ? 'Role' : 'Roles',
        }}
      />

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
          {/* Name */}
          <GlassCard style={styles.section}>
            <Text style={styles.fieldLabel}>Role Name *</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g. Viewer, Operator, DevOps Lead"
              placeholderTextColor={COLORS.textTertiary}
              value={name}
              onChangeText={setName}
              maxLength={100}
              autoFocus={!isEditing}
            />
          </GlassCard>

          {/* Description */}
          <GlassCard style={styles.section}>
            <Text style={styles.fieldLabel}>Description</Text>
            <Text style={styles.fieldHint}>Optional description of what this role can do</Text>
            <TextInput
              style={[styles.textInput, styles.multilineInput]}
              placeholder="Describe the purpose and scope of this role..."
              placeholderTextColor={COLORS.textTertiary}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              maxLength={500}
            />
          </GlassCard>

          {/* Permissions */}
          <GlassCard style={styles.section}>
            <Text style={styles.fieldLabel}>Permissions</Text>
            <Text style={styles.fieldHint}>
              {selectedCount} selected
            </Text>

            {PERMISSION_GROUPS.map((group) => (
              <View key={group.group} style={styles.permGroup}>
                <Text style={styles.permGroupTitle}>{group.group}</Text>
                {group.permissions.map((perm) => {
                  const isChecked = isSelected(perm);
                  return (
                    <TouchableOpacity
                      key={perm.label}
                      style={styles.permCheckRow}
                      onPress={() => togglePermission(perm)}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={isChecked ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={isChecked ? COLORS.blue : COLORS.textTertiary}
                      />
                      <Text style={[
                        styles.permCheckLabel,
                        isChecked && { color: COLORS.textPrimary },
                      ]}>
                        {perm.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </GlassCard>

          {/* Submit Button */}
          <TouchableOpacity
            style={[
              styles.submitBtn,
              !canSubmit && styles.submitBtnDisabled,
            ]}
            onPress={handleSubmit}
            disabled={!canSubmit || submitting}
            activeOpacity={0.8}
          >
            {submitting ? (
              <Text style={styles.submitBtnText}>
                {isEditing ? 'Saving...' : 'Creating...'}
              </Text>
            ) : (
              <>
                <Ionicons
                  name={isEditing ? 'save-outline' : 'add-circle-outline'}
                  size={20}
                  color={COLORS.buttonPrimaryText}
                />
                <Text style={styles.submitBtnText}>
                  {isEditing ? 'Save Changes' : 'Create Role'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
}

export default function RolesCreateScreen() {
  return (
    <FeatureGate feature="custom_roles">
      <RolesCreateContent />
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
  multilineInput: {
    minHeight: 80,
    paddingTop: SPACING.md,
  },

  /* Permission groups */
  permGroup: {
    marginBottom: SPACING.lg,
  },
  permGroupTitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  permCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  permCheckLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    flex: 1,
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
  submitBtnDisabled: {
    opacity: 0.5,
  },
  submitBtnText: {
    color: COLORS.buttonPrimaryText,
    fontSize: 17,
    fontWeight: '700',
  },
});
