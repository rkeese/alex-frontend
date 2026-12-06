<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { api, ApiError, getErrorMessage, toFormErrors } from '@/services/api';
import type { FeeGroup, FeeGroupRequest, FeeSettings } from '@/types';
import { formatEuro, feeAssignmentOptions } from '@/utils/feeGroups';
import DataTable from 'primevue/datatable';
import Column from 'primevue/column';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import InputNumber from 'primevue/inputnumber';
import Select from 'primevue/select';
import Checkbox from 'primevue/checkbox';
import Tag from 'primevue/tag';
import Message from 'primevue/message';
import ConfirmDialog from 'primevue/confirmdialog';
import { useConfirm } from 'primevue/useconfirm';
import { useToast } from 'primevue/usetoast';
import { useAuthStore } from '@/stores/auth';

const toast = useToast();
const confirm = useConfirm();
const authStore = useAuthStore();

const canWrite = computed(() => authStore.hasPermission('finance:write'));
const canDelete = computed(() => authStore.hasPermission('finance:delete'));

// --- Fee groups ---
const groups = ref<FeeGroup[]>([]);
const loading = ref(false);
const loadError = ref('');

const dialogVisible = ref(false);
const saving = ref(false);
const editingId = ref<string | null>(null);
const form = ref<FeeGroupRequest>(emptyGroup());
const formError = ref('');
const formFieldErrors = ref<Record<string, string>>({});

function emptyGroup(): FeeGroupRequest {
    return {
        name: '',
        description: '',
        amount: 0,
        assignment: '1_ideel',
        min_age: null,
        max_age: null,
        is_active: true,
        sort_order: 0,
    };
}

const assignmentLabel = (value: string) => feeAssignmentOptions.find(o => o.value === value)?.label ?? value;

const toGroupRequest = (g: FeeGroup): FeeGroupRequest => ({
    name: g.name,
    description: g.description,
    amount: g.amount,
    assignment: g.assignment,
    min_age: g.min_age,
    max_age: g.max_age,
    is_active: g.is_active,
    sort_order: g.sort_order,
});

const ageRange = (g: FeeGroup) => {
    if (g.min_age !== null && g.max_age !== null) return `${g.min_age}–${g.max_age} Jahre`;
    if (g.min_age !== null) return `ab ${g.min_age} Jahre`;
    if (g.max_age !== null) return `bis ${g.max_age} Jahre`;
    return '–';
};

const loadGroups = async () => {
    loading.value = true;
    loadError.value = '';
    try {
        groups.value = await api.getFeeGroups();
    } catch (e) {
        loadError.value = 'Beitragsgruppen konnten nicht geladen werden: ' + getErrorMessage(e);
    } finally {
        loading.value = false;
    }
};

const openCreate = () => {
    editingId.value = null;
    const maxSort = groups.value.reduce((max, g) => Math.max(max, g.sort_order), 0);
    form.value = { ...emptyGroup(), sort_order: groups.value.length > 0 ? maxSort + 1 : 0 };
    formError.value = '';
    formFieldErrors.value = {};
    dialogVisible.value = true;
};

const openEdit = (group: FeeGroup) => {
    editingId.value = group.id;
    form.value = { ...toGroupRequest(group), description: group.description ?? '' };
    formError.value = '';
    formFieldErrors.value = {};
    dialogVisible.value = true;
};

const toRequest = (data: FeeGroupRequest): FeeGroupRequest => ({
    ...data,
    name: data.name.trim(),
    description: data.description?.trim() ? data.description.trim() : null,
    amount: data.amount ?? 0,
    min_age: data.min_age ?? null,
    max_age: data.max_age ?? null,
    sort_order: data.sort_order ?? 0,
});

const saveGroup = async () => {
    formError.value = '';
    formFieldErrors.value = {};
    const request = toRequest(form.value);

    if (!request.name) formFieldErrors.value.name = 'Bezeichnung ist ein Pflichtfeld.';
    if (request.amount === null || request.amount === undefined || request.amount < 0) {
        formFieldErrors.value.amount = 'Der Betrag darf nicht negativ sein.';
    }
    if (request.min_age !== null && request.max_age !== null && request.min_age > request.max_age) {
        formFieldErrors.value.max_age = 'Das Höchstalter muss größer oder gleich dem Mindestalter sein.';
    }
    if (Object.keys(formFieldErrors.value).length > 0) {
        formError.value = 'Bitte überprüfen Sie Ihre Eingaben.';
        return;
    }

    saving.value = true;
    try {
        if (editingId.value) {
            await api.updateFeeGroup(editingId.value, request);
            toast.add({ severity: 'success', summary: 'Gespeichert', detail: `Beitragsgruppe „${request.name}“ wurde gespeichert.`, life: 3000 });
        } else {
            await api.createFeeGroup(request);
            toast.add({ severity: 'success', summary: 'Angelegt', detail: `Beitragsgruppe „${request.name}“ wurde angelegt.`, life: 3000 });
        }
        dialogVisible.value = false;
        await loadGroups();
    } catch (e) {
        const errors = toFormErrors(e);
        formFieldErrors.value = errors.fields;
        formError.value = errors.general.length > 0 ? errors.general.join(' ') : getErrorMessage(e);
    } finally {
        saving.value = false;
    }
};

const setActive = async (group: FeeGroup, active: boolean) => {
    try {
        await api.updateFeeGroup(group.id, { ...toGroupRequest(group), is_active: active });
        toast.add({
            severity: 'success',
            summary: active ? 'Aktiviert' : 'Deaktiviert',
            detail: `Beitragsgruppe „${group.name}“ wurde ${active ? 'aktiviert' : 'deaktiviert'}.`,
            life: 3000,
        });
        await loadGroups();
    } catch (e) {
        toast.add({ severity: 'error', summary: 'Fehler', detail: getErrorMessage(e), life: 5000 });
    }
};

const deleteGroup = (group: FeeGroup) => {
    confirm.require({
        header: 'Beitragsgruppe löschen',
        message: `Möchten Sie die Beitragsgruppe „${group.name}“ wirklich löschen?`,
        icon: 'pi pi-exclamation-triangle',
        acceptLabel: 'Löschen',
        rejectLabel: 'Abbrechen',
        acceptClass: 'p-button-danger',
        accept: async () => {
            try {
                await api.deleteFeeGroup(group.id);
                toast.add({ severity: 'success', summary: 'Gelöscht', detail: `Beitragsgruppe „${group.name}“ wurde gelöscht.`, life: 3000 });
                await loadGroups();
            } catch (e) {
                if (e instanceof ApiError && e.code === 'in_use' && group.is_active && canWrite.value) {
                    offerDeactivate(group, e.message);
                } else {
                    toast.add({ severity: 'error', summary: 'Löschen nicht möglich', detail: getErrorMessage(e), life: 6000 });
                }
            }
        },
    });
};

const offerDeactivate = (group: FeeGroup, reason: string) => {
    // Wait for the first dialog to close before opening the next one
    setTimeout(() => {
        confirm.require({
            header: 'Löschen nicht möglich',
            message: `${reason} Möchten Sie die Gruppe stattdessen deaktivieren? Sie wird dann bei neuen Zuordnungen nicht mehr angeboten.`,
            icon: 'pi pi-info-circle',
            acceptLabel: 'Deaktivieren',
            rejectLabel: 'Abbrechen',
            accept: () => setActive(group, false),
        });
    }, 0);
};

// --- Central due date ---
const monthOptions = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
].map((label, index) => ({ label, value: index + 1 }));

// Days per month; 29 February is allowed (counts as 28 February in other years)
const daysInMonth = (month: number) => [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 31;

const feeSettings = ref<FeeSettings>({ due_month: null, due_day: null });
const dueMonth = ref<number | null>(null);
const dueDay = ref<number | null>(null);
const settingsLoading = ref(false);
const settingsSaving = ref(false);
const settingsError = ref('');

const dayOptions = computed(() => {
    const max = dueMonth.value ? daysInMonth(dueMonth.value) : 31;
    return Array.from({ length: max }, (_, i) => ({ label: `${i + 1}.`, value: i + 1 }));
});

const hasDueDate = computed(() => feeSettings.value.due_month !== null && feeSettings.value.due_day !== null);
const dueDateText = computed(() => {
    if (!hasDueDate.value) return '';
    const month = monthOptions.find(m => m.value === feeSettings.value.due_month)?.label ?? '';
    return `${feeSettings.value.due_day}. ${month}`;
});
const settingsChanged = computed(() =>
    dueMonth.value !== feeSettings.value.due_month || dueDay.value !== feeSettings.value.due_day,
);

const onMonthChange = () => {
    if (dueMonth.value && dueDay.value && dueDay.value > daysInMonth(dueMonth.value)) {
        dueDay.value = daysInMonth(dueMonth.value);
    }
};

const applySettings = (settings: FeeSettings) => {
    feeSettings.value = settings;
    dueMonth.value = settings.due_month;
    dueDay.value = settings.due_day;
};

const loadSettings = async () => {
    settingsLoading.value = true;
    settingsError.value = '';
    try {
        applySettings(await api.getFeeSettings());
    } catch (e) {
        settingsError.value = 'Die Fälligkeit konnte nicht geladen werden: ' + getErrorMessage(e);
    } finally {
        settingsLoading.value = false;
    }
};

const saveSettings = async () => {
    settingsError.value = '';
    if (!dueMonth.value || !dueDay.value) {
        settingsError.value = 'Bitte wählen Sie Tag und Monat.';
        return;
    }
    settingsSaving.value = true;
    try {
        const saved = await api.updateFeeSettings({ due_month: dueMonth.value, due_day: dueDay.value });
        applySettings({ due_month: saved?.due_month ?? dueMonth.value, due_day: saved?.due_day ?? dueDay.value });
        toast.add({ severity: 'success', summary: 'Gespeichert', detail: `Die Beiträge sind jährlich am ${dueDateText.value} fällig.`, life: 4000 });
    } catch (e) {
        settingsError.value = 'Speichern fehlgeschlagen: ' + getErrorMessage(e);
    } finally {
        settingsSaving.value = false;
    }
};

const removeSettings = () => {
    confirm.require({
        header: 'Zentrale Fälligkeit entfernen',
        message: 'Ohne zentrale Fälligkeit gilt wieder das Fälligkeitsdatum, das bei den einzelnen Mitgliedern eingetragen ist. Fortfahren?',
        icon: 'pi pi-exclamation-triangle',
        acceptLabel: 'Entfernen',
        rejectLabel: 'Abbrechen',
        acceptClass: 'p-button-danger',
        accept: async () => {
            settingsSaving.value = true;
            settingsError.value = '';
            try {
                await api.deleteFeeSettings();
                applySettings({ due_month: null, due_day: null });
                toast.add({ severity: 'success', summary: 'Entfernt', detail: 'Die zentrale Fälligkeit wurde entfernt.', life: 3000 });
            } catch (e) {
                settingsError.value = 'Entfernen fehlgeschlagen: ' + getErrorMessage(e);
            } finally {
                settingsSaving.value = false;
            }
        },
    });
};

onMounted(() => {
    loadGroups();
    loadSettings();
});
</script>

<template>
    <div class="card">
        <ConfirmDialog />

        <div class="flex justify-between items-center mb-4">
            <h1 class="text-2xl font-bold text-gray-800 dark:text-gray-100">Beitragsgruppen</h1>
            <Button v-if="canWrite" label="Neue Beitragsgruppe" icon="pi pi-plus" @click="openCreate" />
        </div>

        <Card class="mb-6">
            <template #title>Fälligkeit der Mitgliedsbeiträge</template>
            <template #content>
                <p class="text-sm text-gray-600 dark:text-gray-300 mb-4">
                    Die Fälligkeit gilt jedes Jahr für alle Mitglieder. Ein bei einem Mitglied eingetragenes
                    abweichendes Fälligkeitsdatum im Beitragsjahr hat Vorrang.
                </p>
                <Message v-if="settingsError" severity="error" class="mb-4" :closable="false">{{ settingsError }}</Message>
                <div class="flex flex-col md:flex-row gap-4 md:items-end">
                    <div class="flex flex-col gap-2">
                        <label for="due_day" class="font-bold">Tag</label>
                        <Select id="due_day" v-model="dueDay" :options="dayOptions" optionLabel="label" optionValue="value"
                            placeholder="Tag" class="w-32" :disabled="!canWrite || settingsLoading" />
                    </div>
                    <div class="flex flex-col gap-2">
                        <label for="due_month" class="font-bold">Monat</label>
                        <Select id="due_month" v-model="dueMonth" :options="monthOptions" optionLabel="label" optionValue="value"
                            placeholder="Monat" class="w-48" :disabled="!canWrite || settingsLoading" @change="onMonthChange" />
                    </div>
                    <div v-if="canWrite" class="flex gap-2">
                        <Button label="Speichern" icon="pi pi-check" :loading="settingsSaving"
                            :disabled="!settingsChanged || !dueDay || !dueMonth" @click="saveSettings" />
                        <Button v-if="hasDueDate" label="Entfernen" icon="pi pi-times" severity="secondary"
                            :disabled="settingsSaving" @click="removeSettings" />
                    </div>
                </div>
                <p class="text-sm mt-3" :class="hasDueDate ? 'text-gray-700 dark:text-gray-200' : 'text-orange-600'">
                    <template v-if="settingsLoading">Wird geladen …</template>
                    <template v-else-if="hasDueDate">Aktuell fällig: jährlich am <strong>{{ dueDateText }}</strong>.</template>
                    <template v-else>Keine zentrale Fälligkeit eingestellt. Es gilt das Fälligkeitsdatum am jeweiligen Mitglied.</template>
                </p>
            </template>
        </Card>

        <Message v-if="loadError" severity="error" class="mb-4" :closable="false">{{ loadError }}</Message>

        <DataTable :value="groups" :loading="loading" stripedRows class="p-datatable-sm" tableStyle="min-width: 50rem">
            <template #empty>Keine Beitragsgruppen vorhanden.</template>
            <Column field="name" header="Bezeichnung">
                <template #body="{ data }">
                    <div class="font-bold">{{ data.name }}</div>
                    <div v-if="data.description" class="text-sm text-gray-500">{{ data.description }}</div>
                </template>
            </Column>
            <Column field="amount" header="Jahresbeitrag" style="width: 10rem">
                <template #body="{ data }">{{ formatEuro(data.amount) }}</template>
            </Column>
            <Column header="Alter" style="width: 10rem">
                <template #body="{ data }">{{ ageRange(data) }}</template>
            </Column>
            <Column field="assignment" header="Beitragsbuchungskonto">
                <template #body="{ data }">{{ assignmentLabel(data.assignment) }}</template>
            </Column>
            <Column field="is_active" header="Status" style="width: 8rem">
                <template #body="{ data }">
                    <Tag :value="data.is_active ? 'aktiv' : 'inaktiv'" :severity="data.is_active ? 'success' : 'secondary'" />
                </template>
            </Column>
            <Column v-if="canWrite || canDelete" header="Aktionen" style="width: 10rem">
                <template #body="{ data }">
                    <div class="flex gap-1">
                        <Button v-if="canWrite" icon="pi pi-pencil" severity="info" text rounded aria-label="Bearbeiten"
                            v-tooltip.top="'Bearbeiten'" @click="openEdit(data)" />
                        <Button v-if="canWrite" :icon="data.is_active ? 'pi pi-eye-slash' : 'pi pi-eye'" severity="secondary" text rounded
                            :aria-label="data.is_active ? 'Deaktivieren' : 'Aktivieren'"
                            v-tooltip.top="data.is_active ? 'Deaktivieren' : 'Aktivieren'" @click="setActive(data, !data.is_active)" />
                        <Button v-if="canDelete" icon="pi pi-trash" severity="danger" text rounded aria-label="Löschen"
                            v-tooltip.top="'Löschen'" @click="deleteGroup(data)" />
                    </div>
                </template>
            </Column>
        </DataTable>
        <p class="text-sm text-gray-500 mt-2">
            Änderungen am Betrag gelten ab dem nächsten Einzug für alle Mitglieder der Gruppe.
            Die Altersangaben dienen nur als Vorschlag beim Anlegen neuer Mitglieder.
        </p>

        <Dialog v-model:visible="dialogVisible" modal :header="editingId ? 'Beitragsgruppe bearbeiten' : 'Neue Beitragsgruppe'" :style="{ width: '36rem' }">
            <Message v-if="formError" severity="error" class="mb-4" :closable="false">{{ formError }}</Message>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="flex flex-col gap-2 md:col-span-2">
                    <label for="fg_name" class="font-bold">Bezeichnung *</label>
                    <InputText id="fg_name" v-model="form.name" :invalid="!!formFieldErrors.name" autofocus />
                    <small v-if="formFieldErrors.name" class="text-red-600">{{ formFieldErrors.name }}</small>
                </div>
                <div class="flex flex-col gap-2 md:col-span-2">
                    <label for="fg_description" class="font-bold">Beschreibung</label>
                    <InputText id="fg_description" v-model="form.description" :invalid="!!formFieldErrors.description" />
                    <small v-if="formFieldErrors.description" class="text-red-600">{{ formFieldErrors.description }}</small>
                </div>
                <div class="flex flex-col gap-2">
                    <label for="fg_amount" class="font-bold">Jahresbeitrag *</label>
                    <InputNumber inputId="fg_amount" v-model="form.amount" mode="currency" currency="EUR" locale="de-DE" :min="0" :invalid="!!formFieldErrors.amount" />
                    <small v-if="formFieldErrors.amount" class="text-red-600">{{ formFieldErrors.amount }}</small>
                </div>
                <div class="flex flex-col gap-2">
                    <label for="fg_assignment" class="font-bold">Beitragsbuchungskonto</label>
                    <Select id="fg_assignment" v-model="form.assignment" :options="feeAssignmentOptions" optionLabel="label" optionValue="value" :invalid="!!formFieldErrors.assignment" />
                    <small v-if="formFieldErrors.assignment" class="text-red-600">{{ formFieldErrors.assignment }}</small>
                </div>
                <div class="flex flex-col gap-2">
                    <label for="fg_min_age" class="font-bold">Mindestalter</label>
                    <InputNumber inputId="fg_min_age" v-model="form.min_age" :min="0" :max="150" :useGrouping="false" placeholder="offen" :invalid="!!formFieldErrors.min_age" />
                    <small v-if="formFieldErrors.min_age" class="text-red-600">{{ formFieldErrors.min_age }}</small>
                </div>
                <div class="flex flex-col gap-2">
                    <label for="fg_max_age" class="font-bold">Höchstalter</label>
                    <InputNumber inputId="fg_max_age" v-model="form.max_age" :min="0" :max="150" :useGrouping="false" placeholder="offen" :invalid="!!formFieldErrors.max_age" />
                    <small v-if="formFieldErrors.max_age" class="text-red-600">{{ formFieldErrors.max_age }}</small>
                </div>
                <div class="flex flex-col gap-2">
                    <label for="fg_sort_order" class="font-bold">Reihenfolge</label>
                    <InputNumber inputId="fg_sort_order" v-model="form.sort_order" :useGrouping="false" :invalid="!!formFieldErrors.sort_order" />
                    <small v-if="formFieldErrors.sort_order" class="text-red-600">{{ formFieldErrors.sort_order }}</small>
                </div>
                <div class="flex items-center gap-2 md:mt-8">
                    <Checkbox inputId="fg_is_active" v-model="form.is_active" binary />
                    <label for="fg_is_active" class="font-bold">Aktiv (zur Auswahl anbieten)</label>
                </div>
            </div>
            <template #footer>
                <Button label="Abbrechen" severity="secondary" text @click="dialogVisible = false" />
                <Button label="Speichern" icon="pi pi-check" :loading="saving" @click="saveGroup" />
            </template>
        </Dialog>
    </div>
</template>
