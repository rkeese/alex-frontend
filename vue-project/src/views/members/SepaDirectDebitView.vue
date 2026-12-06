<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { api, ApiError, getErrorMessage } from '@/services/api';
import type { SepaMember, SepaExport, FeeCollection, ApiFieldError } from '@/types';
import { formatEuro } from '@/utils/feeGroups';
import DataTable from 'primevue/datatable';
import Column from 'primevue/column';
import Button from 'primevue/button';
import DatePicker from 'primevue/datepicker';
import InputNumber from 'primevue/inputnumber';
import InputText from 'primevue/inputtext';
import Card from 'primevue/card';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
import ConfirmDialog from 'primevue/confirmdialog';
import { useConfirm } from 'primevue/useconfirm';
import { useToast } from 'primevue/usetoast';
import { useAuthStore } from '@/stores/auth';

const toast = useToast();
const confirm = useConfirm();
const authStore = useAuthStore();

const canWrite = computed(() => authStore.hasPermission('finance:write'));
const canDelete = computed(() => authStore.hasPermission('finance:delete'));

const executionDate = ref<Date | null>(new Date());
const feeYear = ref<number | null>(null);
const entries = ref<SepaMember[]>([]);
const selectedEntries = ref<SepaMember[]>([]);
const expandedRows = ref<Record<string, boolean>>({});
const previewFilter = ref('');
const loading = ref(false);
const generating = ref(false);
const showPreview = ref(false);
const generateError = ref('');
const generateErrorDetails = ref<ApiFieldError[]>([]);

const sequenceLabels: Record<string, string> = {
    first: 'Erstlastschrift',
    followup: 'Folgelastschrift',
    last: 'Letzte Lastschrift',
};
const sequenceLabel = (value: string) => sequenceLabels[value] ?? value;

const toIsoDate = (date: Date) => {
    // Local date formatting to avoid UTC time zone shifts
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

const formatIsoDate = (value: string | null | undefined) => {
    if (!value) return '';
    const [y, m, d] = value.slice(0, 10).split('-');
    return y && m && d ? `${d}.${m}.${y}` : value;
};

const formatTimestamp = (value: string | null | undefined) => {
    if (!value) return '';
    const date = new Date(value);
    return isNaN(date.getTime()) ? value : date.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
};

const effectiveFeeYear = computed(() => feeYear.value || executionDate.value?.getFullYear() || new Date().getFullYear());

const memberName = (m: { first_name: string; last_name: string }) => `${m.first_name} ${m.last_name}`.trim();

const filteredEntries = computed(() => {
    const terms = previewFilter.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return entries.value;
    return entries.value.filter(e => {
        const text = [
            memberName(e),
            e.member_iban,
            e.mandate_reference,
            ...(e.included_members ?? []).map(memberName),
        ].join(' ').toLowerCase();
        return terms.every(t => text.includes(t));
    });
});

const accountSummaries = computed(() => {
    const groups = new Map<string, { title: string; count: number; total: number }>();
    for (const e of entries.value) {
        const name = e.target_bank_name || e.target_account_holder || 'Unbekanntes Konto';
        const key = e.target_iban || name;
        const group = groups.get(key) ?? { title: `${name} (${e.target_iban})`, count: 0, total: 0 };
        group.count++;
        group.total += e.amount;
        groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => a.title.localeCompare(b.title));
});

const totalAmount = computed(() => entries.value.reduce((sum, e) => sum + e.amount, 0));
const selectedTotal = computed(() => selectedEntries.value.reduce((sum, e) => sum + e.amount, 0));
const includedCount = (list: SepaMember[]) => list.reduce((sum, e) => sum + Math.max(1, e.included_members?.length ?? 0), 0);

// A changed date or year invalidates the preview, so the generated file always matches what was shown.
watch([executionDate, feeYear], () => {
    showPreview.value = false;
    entries.value = [];
    selectedEntries.value = [];
    expandedRows.value = {};
    generateError.value = '';
    generateErrorDetails.value = [];
});

const loadPreview = async () => {
    if (!executionDate.value) {
        toast.add({ severity: 'warn', summary: 'Hinweis', detail: 'Bitte wählen Sie ein Ausführungsdatum.', life: 3000 });
        return;
    }

    loading.value = true;
    generateError.value = '';
    generateErrorDetails.value = [];
    try {
        const response = await api.getSepaMembers(toIsoDate(executionDate.value), feeYear.value);
        entries.value = Array.isArray(response) ? response : [];
        selectedEntries.value = [];
        expandedRows.value = {};
        showPreview.value = true;
    } catch (error) {
        toast.add({ severity: 'error', summary: 'Fehler', detail: 'Fehler beim Laden der Vorschau: ' + getErrorMessage(error), life: 6000 });
    } finally {
        loading.value = false;
    }
};

const confirmGenerate = () => {
    if (!executionDate.value || entries.value.length === 0) return;
    const partial = selectedEntries.value.length > 0;
    const list = partial ? selectedEntries.value : entries.value;
    const total = partial ? selectedTotal.value : totalAmount.value;

    confirm.require({
        header: 'Lastschriftdatei erzeugen',
        message:
            `Es wird eine Lastschriftdatei mit ${list.length} Buchung(en) über ${formatEuro(total)} ` +
            `(Beitragsjahr ${effectiveFeeYear.value}, Ausführung am ${toIsoDate(executionDate.value).split('-').reverse().join('.')}) erzeugt.\n\n` +
            `Die enthaltenen Beiträge werden als eingezogen markiert und erscheinen danach nicht mehr in der Vorschau. ` +
            `Wird die Datei nicht bei der Bank eingereicht, können Sie den Export unten unter „Bisherige Exporte“ stornieren.`,
        icon: 'pi pi-exclamation-triangle',
        acceptLabel: 'Datei erzeugen',
        rejectLabel: 'Abbrechen',
        accept: () => generateXml(partial ? list.map(e => e.member_id) : undefined),
    });
};

const generateXml = async (memberIds?: string[]) => {
    if (!executionDate.value) return;

    generating.value = true;
    generateError.value = '';
    generateErrorDetails.value = [];
    try {
        const dateStr = toIsoDate(executionDate.value);
        const { blob } = await api.generateSepaXml({
            execution_date: dateStr,
            fee_year: feeYear.value || undefined,
            member_ids: memberIds,
        });

        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `sepa_${dateStr}.zip`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);

        toast.add({ severity: 'success', summary: 'Erfolg', detail: 'Die SEPA-Datei wurde erzeugt. Die Beiträge sind als eingezogen markiert.', life: 5000 });
        await Promise.all([loadPreview(), loadExports(), loadCollections()]);
    } catch (error) {
        if (error instanceof ApiError && error.code === 'not_found') {
            toast.add({ severity: 'info', summary: 'Keine Beiträge fällig', detail: error.message, life: 5000 });
        } else {
            generateError.value = 'Fehler beim Erzeugen der Lastschriftdatei: ' + getErrorMessage(error);
            generateErrorDetails.value = error instanceof ApiError ? error.details ?? [] : [];
        }
    } finally {
        generating.value = false;
    }
};

// --- Export history ---
const exports = ref<SepaExport[]>([]);
const exportsLoading = ref(false);

const loadExports = async () => {
    exportsLoading.value = true;
    try {
        const result = await api.getSepaExports();
        exports.value = Array.isArray(result) ? result : [];
    } catch (error) {
        toast.add({ severity: 'error', summary: 'Fehler', detail: 'Bisherige Exporte konnten nicht geladen werden: ' + getErrorMessage(error), life: 6000 });
    } finally {
        exportsLoading.value = false;
    }
};

const cancelExport = (exp: SepaExport) => {
    confirm.require({
        header: 'Export stornieren',
        message:
            `Export vom ${formatTimestamp(exp.created_at)} (${exp.transaction_count} Buchungen, ${formatEuro(exp.total_amount)}) stornieren?\n\n` +
            'Alle enthaltenen Beiträge gelten danach wieder als offen. Nur stornieren, wenn die Datei nicht bei der Bank eingereicht oder von ihr abgelehnt wurde.',
        icon: 'pi pi-exclamation-triangle',
        acceptLabel: 'Stornieren',
        rejectLabel: 'Abbrechen',
        acceptClass: 'p-button-danger',
        accept: async () => {
            try {
                await api.deleteSepaExport(exp.id);
                toast.add({ severity: 'success', summary: 'Storniert', detail: 'Der Export wurde storniert. Die Beiträge sind wieder offen.', life: 4000 });
                await Promise.all([loadExports(), loadCollections(), showPreview.value ? loadPreview() : Promise.resolve()]);
            } catch (error) {
                toast.add({ severity: 'error', summary: 'Fehler', detail: 'Stornieren fehlgeschlagen: ' + getErrorMessage(error), life: 6000 });
            }
        },
    });
};

// --- Collected fees per year ---
const collectionsYear = ref<number>(new Date().getFullYear());
const collections = ref<FeeCollection[]>([]);
const collectionsLoading = ref(false);
const collectionsFilter = ref('');

const filteredCollections = computed(() => {
    const terms = collectionsFilter.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return collections.value;
    return collections.value.filter(c => {
        const text = `${c.member_number} ${c.first_name} ${c.last_name} ${c.payer_name}`.toLowerCase();
        return terms.every(t => text.includes(t));
    });
});

const loadCollections = async () => {
    collectionsLoading.value = true;
    try {
        const result = await api.getFeeCollections(collectionsYear.value || undefined);
        collections.value = Array.isArray(result) ? result : [];
    } catch (error) {
        toast.add({ severity: 'error', summary: 'Fehler', detail: 'Eingezogene Beiträge konnten nicht geladen werden: ' + getErrorMessage(error), life: 6000 });
    } finally {
        collectionsLoading.value = false;
    }
};

watch(collectionsYear, (year) => {
    if (year && year > 1900) loadCollections();
});

const revokeCollection = (c: FeeCollection) => {
    confirm.require({
        header: 'Einzug zurücknehmen',
        message:
            `Einzug des Beitrags ${c.fee_year} für ${memberName(c)} (${formatEuro(c.amount)}) zurücknehmen?\n\n` +
            'Der Beitrag gilt danach wieder als offen und kann erneut eingezogen werden, z. B. nach einer Rücklastschrift oder einem Kontowechsel.',
        icon: 'pi pi-exclamation-triangle',
        acceptLabel: 'Zurücknehmen',
        rejectLabel: 'Abbrechen',
        acceptClass: 'p-button-danger',
        accept: async () => {
            try {
                await api.deleteFeeCollection(c.id);
                toast.add({ severity: 'success', summary: 'Zurückgenommen', detail: `Der Beitrag von ${memberName(c)} ist wieder offen.`, life: 4000 });
                await Promise.all([loadCollections(), showPreview.value ? loadPreview() : Promise.resolve()]);
            } catch (error) {
                toast.add({ severity: 'error', summary: 'Fehler', detail: 'Zurücknehmen fehlgeschlagen: ' + getErrorMessage(error), life: 6000 });
            }
        },
    });
};

const initExecutionDate = async () => {
    try {
        const settings = await api.getFeeSettings();
        if (settings.due_month && settings.due_day) {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const year = today.getFullYear();
            // 29 February counts as 28 February in non-leap years
            const lastDay = new Date(year, settings.due_month, 0).getDate();
            const dueDate = new Date(year, settings.due_month - 1, Math.min(settings.due_day, lastDay));
            // Banks do not accept execution dates in the past
            executionDate.value = dueDate < today ? today : dueDate;
        }
    } catch (error) {
        console.error('Failed to load fee settings', error);
    }
};

onMounted(() => {
    initExecutionDate();
    loadExports();
    loadCollections();
});
</script>

<template>
    <div class="card">
        <ConfirmDialog style="white-space: pre-line; max-width: 40rem" />
        <h1 class="text-2xl font-bold mb-4">SEPA Lastschrifteinzug</h1>

        <Card class="mb-4">
            <template #title>Kontrolle & Export</template>
            <template #content>
                <Message severity="info" class="mb-4" :closable="false">
                    Ehrenmitglieder, inaktive und ausgetretene Mitglieder werden nicht eingezogen.
                    Bereits eingezogene Beiträge des Beitragsjahres erscheinen nicht mehr in der Vorschau.
                </Message>
                <div class="flex flex-col md:flex-row gap-4 md:items-end">
                    <div class="flex flex-col gap-2">
                        <label for="execution_date" class="font-bold">Ausführungsdatum</label>
                        <DatePicker inputId="execution_date" v-model="executionDate" showIcon dateFormat="dd.mm.yy" />
                    </div>
                    <div class="flex flex-col gap-2">
                        <label for="fee_year" class="font-bold">Beitragsjahr</label>
                        <InputNumber inputId="fee_year" v-model="feeYear" :useGrouping="false" :min="2000" :max="2100"
                            :placeholder="String(executionDate?.getFullYear() ?? '')" class="w-36" />
                    </div>
                    <div class="flex gap-2">
                        <Button label="Vorschau laden" icon="pi pi-search" @click="loadPreview" :loading="loading" />
                        <Button v-if="canWrite"
                            :label="selectedEntries.length > 0 ? `Datei für ${selectedEntries.length} Auswahl erzeugen` : 'Datei erzeugen'"
                            icon="pi pi-download" severity="success" @click="confirmGenerate" :loading="generating"
                            :disabled="!showPreview || entries.length === 0 || loading" />
                    </div>
                </div>
                <small class="text-gray-500 block mt-2">
                    Beitragsjahr leer lassen = Jahr des Ausführungsdatums. Für einen Nachzug einzelner Beiträge die
                    Buchungen in der Vorschau auswählen.
                </small>
            </template>
        </Card>

        <Message v-if="generateError" severity="error" class="mb-4" :closable="false">
            <div>{{ generateError }}</div>
            <ul v-if="generateErrorDetails.length > 0" class="list-disc list-inside mt-2 font-normal">
                <li v-for="(d, index) in generateErrorDetails" :key="index">{{ d.message }}</li>
            </ul>
        </Message>

        <div v-if="showPreview" class="mb-8">
            <div v-if="entries.length === 0" class="p-4 text-center">
                Zum gewählten Ausführungsdatum sind keine Beiträge per Lastschrift fällig (Beitragsjahr {{ effectiveFeeYear }}).
            </div>

            <template v-else>
                <div class="flex flex-col md:flex-row md:justify-between md:items-center gap-2 mb-2">
                    <h2 class="text-xl font-bold">Vorschau Beitragsjahr {{ effectiveFeeYear }}</h2>
                    <InputText v-model="previewFilter" placeholder="Vorschau filtern …" class="md:w-72" />
                </div>

                <DataTable v-model:selection="selectedEntries" v-model:expandedRows="expandedRows" :value="filteredEntries"
                    dataKey="member_id" stripedRows size="small" tableStyle="min-width: 60rem">
                    <Column v-if="canWrite" selectionMode="multiple" headerStyle="width: 3rem" />
                    <Column expander style="width: 3rem" />
                    <Column header="Zahler">
                        <template #body="{ data }">
                            <div class="font-bold">{{ memberName(data) }}</div>
                            <div v-if="data.included_members?.length > 1" class="text-sm text-gray-500">
                                zahlt für {{ data.included_members.length }} Mitglieder
                            </div>
                        </template>
                    </Column>
                    <Column field="member_iban" header="IBAN" />
                    <Column field="mandate_reference" header="Mandatsreferenz" />
                    <Column field="sequence_type" header="Sequenz">
                        <template #body="{ data }">
                            <Tag :value="sequenceLabel(data.sequence_type)" :severity="data.sequence_type === 'first' ? 'warn' : 'secondary'" />
                        </template>
                    </Column>
                    <Column field="remittance_info" header="Verwendungszweck">
                        <template #body="{ data }">{{ data.remittance_info || data.fee_label }}</template>
                    </Column>
                    <Column field="amount" header="Betrag" style="text-align: right">
                        <template #body="{ data }">{{ formatEuro(data.amount) }}</template>
                    </Column>
                    <template #expansion="{ data }">
                        <div class="p-2">
                            <div class="text-sm text-gray-500 mb-2">
                                Vereinskonto: {{ data.target_bank_name || data.target_account_holder }} ({{ data.target_iban }})
                            </div>
                            <DataTable :value="data.included_members" size="small">
                                <Column header="Enthaltener Beitrag">
                                    <template #body="slot">{{ memberName(slot.data) }}</template>
                                </Column>
                                <Column field="amount" header="Betrag" style="text-align: right">
                                    <template #body="slot">{{ formatEuro(slot.data.amount) }}</template>
                                </Column>
                            </DataTable>
                        </div>
                    </template>
                </DataTable>

                <div class="mt-4 p-4 border-t flex flex-col gap-1">
                    <div v-for="summary in accountSummaries" :key="summary.title" class="flex justify-between">
                        <span><i class="pi pi-building mr-2"></i>{{ summary.title }}</span>
                        <span>{{ summary.count }} Buchungen | {{ formatEuro(summary.total) }}</span>
                    </div>
                    <div class="flex justify-between font-bold text-lg mt-2">
                        <span>Gesamt: {{ entries.length }} Buchungen mit {{ includedCount(entries) }} Beiträgen</span>
                        <span>{{ formatEuro(totalAmount) }}</span>
                    </div>
                    <div v-if="selectedEntries.length > 0" class="flex justify-between text-primary">
                        <span>Ausgewählt: {{ selectedEntries.length }} Buchungen</span>
                        <span>{{ formatEuro(selectedTotal) }}</span>
                    </div>
                </div>
            </template>
        </div>

        <Card class="mb-4">
            <template #title>Bisherige Exporte</template>
            <template #content>
                <DataTable :value="exports" :loading="exportsLoading" stripedRows size="small" paginator :rows="5">
                    <template #empty>Noch keine Lastschriftdateien erzeugt.</template>
                    <Column field="created_at" header="Erstellt am">
                        <template #body="{ data }">{{ formatTimestamp(data.created_at) }}</template>
                    </Column>
                    <Column field="execution_date" header="Ausführungsdatum">
                        <template #body="{ data }">{{ formatIsoDate(data.execution_date) }}</template>
                    </Column>
                    <Column field="fee_year" header="Beitragsjahr" />
                    <Column field="transaction_count" header="Buchungen" />
                    <Column field="total_amount" header="Summe" style="text-align: right">
                        <template #body="{ data }">{{ formatEuro(data.total_amount) }}</template>
                    </Column>
                    <Column v-if="canDelete" header="Aktionen" style="width: 8rem">
                        <template #body="{ data }">
                            <Button icon="pi pi-undo" label="Storno" severity="danger" text size="small" @click="cancelExport(data)" />
                        </template>
                    </Column>
                </DataTable>
            </template>
        </Card>

        <Card>
            <template #title>Eingezogene Beiträge</template>
            <template #content>
                <div class="flex flex-col md:flex-row gap-4 md:items-end mb-4">
                    <div class="flex flex-col gap-2">
                        <label for="collections_year" class="font-bold">Beitragsjahr</label>
                        <InputNumber inputId="collections_year" v-model="collectionsYear" :useGrouping="false" :min="2000" :max="2100" showButtons class="w-40" />
                    </div>
                    <InputText v-model="collectionsFilter" placeholder="Filtern nach Name oder Nr. …" class="md:w-72" />
                </div>
                <DataTable :value="filteredCollections" :loading="collectionsLoading" stripedRows size="small" paginator :rows="10">
                    <template #empty>Für dieses Beitragsjahr wurden noch keine Beiträge eingezogen.</template>
                    <Column field="member_number" header="Nr." sortable />
                    <Column header="Mitglied" sortable sortField="last_name">
                        <template #body="{ data }">{{ memberName(data) }}</template>
                    </Column>
                    <Column field="payer_name" header="Bezahlt von">
                        <template #body="{ data }">{{ data.payer_member_id && data.payer_member_id !== data.member_id ? data.payer_name : 'selbst' }}</template>
                    </Column>
                    <Column field="amount" header="Betrag" style="text-align: right">
                        <template #body="{ data }">{{ formatEuro(data.amount) }}</template>
                    </Column>
                    <Column field="sequence_type" header="Sequenz">
                        <template #body="{ data }">{{ sequenceLabel(data.sequence_type) }}</template>
                    </Column>
                    <Column field="collection_date" header="Einzugsdatum" sortable>
                        <template #body="{ data }">{{ formatIsoDate(data.collection_date) }}</template>
                    </Column>
                    <Column v-if="canDelete" header="Aktionen" style="width: 10rem">
                        <template #body="{ data }">
                            <Button icon="pi pi-replay" label="Zurücknehmen" severity="danger" text size="small" @click="revokeCollection(data)" />
                        </template>
                    </Column>
                </DataTable>
            </template>
        </Card>
    </div>
</template>
