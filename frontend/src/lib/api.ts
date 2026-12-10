/**
 * API client para el portal de cliente Grucore.
 * Gestiona tokens JWT (access en sessionStorage, refresh en localStorage).
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'

// ─── Token helpers ────────────────────────────────────────────────────────────

// Duración cookie = lifetime del refresh token (7 días)
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7

export function setTokens(access: string, refresh: string) {
  if (typeof window === 'undefined') return
  sessionStorage.setItem('access_token', access)
  localStorage.setItem('refresh_token', refresh)
  // Cookie para middleware (no httpOnly — se setea desde cliente)
  document.cookie = `grucore_session=1; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax`
}

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null
  return sessionStorage.getItem('access_token')
}

export function clearTokens() {
  if (typeof window === 'undefined') return
  sessionStorage.removeItem('access_token')
  localStorage.removeItem('refresh_token')
  document.cookie = 'grucore_session=; path=/; max-age=0; SameSite=Lax'
  document.cookie = 'grucore_role=; path=/; max-age=0; SameSite=Lax'
}

async function refreshAccessToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null
  const refresh = localStorage.getItem('refresh_token')
  if (!refresh) return null

  const res = await fetch(`${API_URL}/api/auth/token/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  })

  if (!res.ok) { clearTokens(); return null }

  const data = await res.json()
  sessionStorage.setItem('access_token', data.access)
  if (data.refresh) localStorage.setItem('refresh_token', data.refresh)
  return data.access
}

// ─── Core fetch ───────────────────────────────────────────────────────────────

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const isFormData = options.body instanceof FormData
  const makeReq = (token: string | null) =>
    fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
    })

  let token = getAccessToken()

  // Si no hay access token en sessionStorage pero hay refresh token,
  // intentar renovar antes de la primera llamada (ej: nueva pestaña o recarga)
  if (!token) {
    token = await refreshAccessToken()
  }

  let res = await makeReq(token)

  if (res.status === 401) {
    const newToken = await refreshAccessToken()
    if (newToken) {
      res = await makeReq(newToken)
    } else {
      if (typeof window !== 'undefined') {
        const isERP = window.location.pathname.startsWith('/erp')
        window.location.href = isERP ? '/erp/login' : '/portal'
      }
      throw new Error('Sesión expirada')
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    const e = new Error((err as any).detail ?? `Error ${res.status}`) as Error & { status?: number; data?: unknown }
    e.status = res.status
    e.data   = err
    throw e
  }

  // 204 No Content
  if (res.status === 204) return undefined as unknown as T
  return res.json()
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface User {
  id: number
  email: string
  username: string
  first_name: string
  last_name: string
  full_name: string
  role: string
  phone: string
  avatar_url: string
  preferred_language: string
  preferred_currency: string
  email_notifications?: boolean
  weekly_digest?: boolean
}

export interface Phase {
  id: number
  project: number
  name: string
  order: number
  status: string
  start_date: string | null
  end_date: string | null
  budget_allocated_gtq: string
}

export interface MilestoneEvidence {
  id: number
  milestone: number
  photo_url: string
  caption: string
  uploaded_by_name: string
  uploaded_at: string
}

export interface MilestoneApproval {
  id: number
  milestone: number
  status: string
  company_approved_by: number | null
  company_approved_by_name: string | null
  company_approved_at: string | null
  company_notes: string
  client_approved_at: string | null
  client_notes: string
  created_at: string
  updated_at: string
}

export interface PaymentMilestone {
  id: number
  project: number
  phase: number | null
  phase_name: string | null
  name: string
  description: string
  order: number
  amount_gtq: string
  amount_usd: number | null
  percentage_of_total: number
  progress_required_pct: number
  status: MilestoneStatusValue
  due_date: string | null
  paid_at: string | null
  notes: string
  evidence: MilestoneEvidence[]
  approval: MilestoneApproval | null
  created_at: string
  updated_at: string
}

export type MilestoneStatusValue =
  | 'pending'
  | 'evidence_submitted'
  | 'awaiting_approval'
  | 'approved'
  | 'paid'
  | 'disputed'
  | 'cancelled'

export interface ProgressPhoto {
  id: number
  update: number
  photo_url: string
  caption: string
  taken_at: string | null
  uploaded_at: string
}

export interface ProgressUpdate {
  id: number
  project: number
  phase: number | null
  date: string
  progress_pct: number
  weather: string
  temperature: number | null
  labor_count: number
  activities: string[]
  materials: string[]
  notes: string
  photos: ProgressPhoto[]
  created_at: string
}

export interface ClientInfo {
  id: number
  name: string
  email: string
  phone: string
  company: string
  avatar_url: string | null
}

export interface ProjectList {
  id: number
  name: string
  slug: string
  project_type: string
  status: string
  client_id: number | null
  client_name: string
  project_manager_name: string | null
  project_manager_avatar: string | null
  start_date: string | null
  estimated_end: string | null
  actual_end: string | null
  total_budget_gtq: string
  total_budget_usd: number | null
  base_currency: string
  progress_percentage: number
  cover_photo_url: string | null
  is_archived: boolean
  archived_at: string | null
  created_at: string
}

export interface ProjectDetail extends ProjectList {
  adjusted_end?: string | null
  description: string
  address: string
  city: string
  department: string
  exchange_rate_snapshot: string
  phases: Phase[]
  milestones: PaymentMilestone[]
  client: ClientInfo
}

export interface PaginatedResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export async function login(email: string, password: string): Promise<User> {
  const data = await apiFetch<{ access: string; refresh: string }>(
    '/api/auth/token/',
    { method: 'POST', body: JSON.stringify({ email, password }) },
  )
  setTokens(data.access, data.refresh)
  const user = await getMe()
  // Cookie de rol para que el middleware pueda distinguir cliente vs. staff
  if (typeof window !== 'undefined') {
    document.cookie = `grucore_role=${user.role}; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax`
  }
  return user
}

export function logout() {
  clearTokens()
  if (typeof window !== 'undefined') window.location.href = '/portal'
}

// ─── Usuarios ─────────────────────────────────────────────────────────────────

export function getMe(): Promise<User> {
  return apiFetch<User>('/api/users/me/')
}

export function updateMe(data: Partial<Pick<User, 'first_name' | 'last_name' | 'phone' | 'preferred_language' | 'preferred_currency' | 'email_notifications' | 'weekly_digest'>>): Promise<User> {
  return apiFetch<User>('/api/users/me/', { method: 'PATCH', body: JSON.stringify(data) })
}

export async function uploadAvatar(file: File): Promise<User> {
  const token = getAccessToken()
  const form  = new FormData()
  form.append('avatar', file)
  const res = await fetch(`${API_URL}/api/users/me/avatar/`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error((err as any).detail ?? `Error ${res.status}`)
  }
  return res.json()
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await apiFetch('/api/users/me/change-password/', {
    method: 'POST',
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  })
}

// ─── Proyectos ────────────────────────────────────────────────────────────────

export function getMyProjects(params?: { is_archived?: boolean }): Promise<PaginatedResponse<ProjectList>> {
  const qs = params?.is_archived !== undefined ? `?is_archived=${params.is_archived}` : ''
  return apiFetch<PaginatedResponse<ProjectList>>(`/api/projects/${qs}`)
}

export function getProject(id: number): Promise<ProjectDetail> {
  return apiFetch<ProjectDetail>(`/api/projects/${id}/`)
}

// ─── Bitácora ─────────────────────────────────────────────────────────────────

export function getProjectProgress(
  projectId: number,
  page = 1,
): Promise<PaginatedResponse<ProgressUpdate>> {
  return apiFetch<PaginatedResponse<ProgressUpdate>>(
    `/api/projects/${projectId}/progress/?page=${page}&page_size=12`,
  )
}

// ─── Mensajes ─────────────────────────────────────────────────────────────────

export interface ProjectMessage {
  id: number
  project: number
  author: number | null
  author_name: string
  author_is_client?: boolean
  body: string
  parent: number | null
  replies: ProjectMessage[]
  created_at: string
  updated_at: string
}

export function getProjectMessages(projectId: number): Promise<ProjectMessage[]> {
  return apiFetch<any>(`/api/projects/${projectId}/messages/`)
    .then((res) => res.results ?? res)
}

export function sendProjectMessage(projectId: number, body: string, parentId?: number): Promise<ProjectMessage> {
  return apiFetch<ProjectMessage>(`/api/projects/${projectId}/messages/`, {
    method: 'POST',
    body: JSON.stringify({ body, ...(parentId ? { parent: parentId } : {}) }),
  })
}

export interface InboxConversation {
  project_id: number
  project_name: string
  client_name: string
  message_count: number
  unread_count: number
  last_message_at: string
  last_message: { body: string; author_name: string; author_is_client: boolean } | null
}

export function getMessageInbox(): Promise<{ results: InboxConversation[]; total_unread: number }> {
  return apiFetch(`/api/messages/inbox/`)
}

// ─── Dashboard ERP ────────────────────────────────────────────────────────────

export type ProjectHealthLevel = 'ok' | 'warning' | 'critical'

export interface DashboardProjectHealth {
  id: number
  name: string
  client_name: string
  progress_pct: number
  start_date: string | null
  estimated_end: string | null
  days_left: number | null
  health: ProjectHealthLevel
  reasons: string[]
  // Solo para roles con acceso financiero
  contract_value?: number
  budget_cost?: number
  actual_cost?: number
  cost_used_pct?: number | null
  invoiced?: number
  invoiced_pct?: number | null
  gross_margin_pct?: number | null
}

export interface DashboardAttentionItem {
  kind: 'rfi' | 'change_order' | 'milestone' | 'punch' | 'receipt' | 'selection' | 'warranty'
  title: string
  project_id: number
  project_name: string
  date: string | null
  overdue: boolean
}

export interface DashboardSummary {
  generated_at: string
  can_view_financials: boolean
  projects_by_status: Record<string, number>
  projects_health: DashboardProjectHealth[]
  attention: {
    counts: {
      rfis_open: number
      rfis_overdue: number
      punch_open: number
      punch_overdue: number
      change_orders_pending: number
      submittals_pending: number
      milestones_pending: number
      unread_messages: number
      expenses_pending?: number
      receipts_pending?: number
      selections_overdue?: number
      selections_to_confirm?: number
      warranty_open?: number
    }
    items: DashboardAttentionItem[]
  }
  operations: {
    week_start: string
    hours_week: number
    overtime_week: number
    workers_week: number
    hours_by_project: { project_id: number; project_name: string; hours: number }[]
    low_stock_count: number
    low_stock_items: { id: number; name: string; stock: number; min: number; unit: string }[]
  }
  kpis?: {
    active_projects: number
    at_risk_projects: number
    contract_value_active: number
    invoiced_total: number
    collected_total: number
    collection_rate_pct: number | null
    ar_outstanding: number
    ar_overdue: number
    avg_gross_margin_pct: number | null
  }
  cash_flow?: {
    milestones_buckets: { overdue: number; d30: number; d60: number; d90: number }
    upcoming_milestones: {
      id: number; name: string; project_id: number; project_name: string
      amount: number; due_date: string; days: number; status: string
    }[]
    ar_aging: { current: number; '1_30': number; '31_60': number; '61_90': number; over_90: number; total: number }
    monthly_trend: { month: string; invoiced: number; collected: number }[]
  }
  commercial?: {
    leads_active: number
    leads_hot: number
    pipeline_value: number
    leads_won_90d: number
    leads_lost_90d: number
    win_rate_pct: number | null
    quotes_sent_open: number
    quotes_approved_90d: number
    quotes_rejected_90d: number
  }
}

// ─── Estado de cuenta y comprobantes de pago ─────────────────────────────────

export type PaymentMethod = 'transfer' | 'deposit' | 'check' | 'card' | 'cash' | 'other'
export type PaymentReceiptStatus = 'pending' | 'confirmed' | 'rejected'

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  transfer: 'Transferencia bancaria',
  deposit:  'Depósito bancario',
  check:    'Cheque',
  card:     'Tarjeta',
  cash:     'Efectivo',
  other:    'Otro',
}

export interface PaymentReceipt {
  id: number
  project: number
  invoice: number | null
  invoice_number: string | null
  milestone: number | null
  milestone_name: string | null
  amount_gtq: string
  payment_date: string
  method: PaymentMethod
  method_display: string
  reference: string
  file_url: string | null
  notes: string
  status: PaymentReceiptStatus
  status_display: string
  submitted_by_name: string | null
  reviewed_by_name: string | null
  reviewed_at: string | null
  review_notes: string
  created_at: string
  applied?: string[]
}

export interface StatementInvoice {
  id: number
  invoice_number: string
  fel_number: string
  title: string
  issue_date: string
  due_date: string | null
  amount: number
  tax: number
  total: number
  status: 'sent' | 'viewed' | 'overdue' | 'paid'
  paid_at: string | null
  milestone_id: number | null
  has_pending_receipt: boolean
}

export interface ProjectStatement {
  project: { id: number; name: string }
  as_of: string
  contract: {
    original: number
    change_orders_total: number
    current: number
    change_orders: { id: number; number: number; title: string; amount: number; schedule_days_impact: number }[]
  }
  totals: {
    invoiced: number
    paid: number
    balance: number
    overdue: number
    to_invoice: number
    paid_pct_of_contract: number | null
  }
  invoices: StatementInvoice[]
  milestones: {
    id: number; name: string; amount: number; due_date: string | null
    status: string; paid_at: string | null; has_pending_receipt: boolean
  }[]
  payments: { kind: 'invoice' | 'milestone' | 'receipt'; label: string; amount: number; date: string | null }[]
  receipts: PaymentReceipt[]
  bank_info: {
    bank_name: string
    account_name: string
    account_number: string
    account_type: string
    payment_instructions: string
  } | null
}

export function getProjectStatement(projectId: number): Promise<ProjectStatement> {
  return apiFetch<ProjectStatement>(`/api/projects/${projectId}/statement/`)
}

export function getPaymentReceipts(projectId: number): Promise<PaymentReceipt[]> {
  return apiFetch<PaymentReceipt[]>(`/api/projects/${projectId}/payment-receipts/`)
}

export function uploadPaymentReceipt(
  projectId: number,
  data: {
    file: File
    amount_gtq: string
    payment_date: string
    method: PaymentMethod
    reference?: string
    notes?: string
    invoice?: number | null
    milestone?: number | null
  },
): Promise<PaymentReceipt> {
  const fd = new FormData()
  fd.append('file', data.file)
  fd.append('amount_gtq', data.amount_gtq)
  fd.append('payment_date', data.payment_date)
  fd.append('method', data.method)
  if (data.reference) fd.append('reference', data.reference)
  if (data.notes) fd.append('notes', data.notes)
  if (data.invoice) fd.append('invoice', String(data.invoice))
  if (data.milestone) fd.append('milestone', String(data.milestone))
  return apiFetch<PaymentReceipt>(`/api/projects/${projectId}/payment-receipts/`, { method: 'POST', body: fd })
}

export function reviewPaymentReceipt(
  projectId: number,
  receiptId: number,
  action: 'confirm' | 'reject',
  notes = '',
  apply = true,
): Promise<PaymentReceipt> {
  return apiFetch<PaymentReceipt>(`/api/projects/${projectId}/payment-receipts/${receiptId}/review/`, {
    method: 'POST',
    body: JSON.stringify({ action, notes, apply }),
  })
}

// ─── Selección de acabados ────────────────────────────────────────────────────

export type SelectionStatus = 'draft' | 'open' | 'selected' | 'confirmed' | 'cancelled'
export type SelectionCategory =
  | 'flooring' | 'tiles' | 'countertops' | 'cabinets' | 'fixtures'
  | 'lighting' | 'paint' | 'appliances' | 'openings' | 'other'

export const SELECTION_CATEGORY_LABELS: Record<SelectionCategory, string> = {
  flooring:    'Pisos',
  tiles:       'Azulejos / revestimientos',
  countertops: 'Encimeras / tableros',
  cabinets:    'Gabinetes / carpintería',
  fixtures:    'Grifería y sanitarios',
  lighting:    'Iluminación',
  paint:       'Pintura y colores',
  appliances:  'Electrodomésticos',
  openings:    'Puertas y ventanas',
  other:       'Otro',
}

export interface SelectionOption {
  id: number
  selection: number
  name: string
  description: string
  image_url: string
  image_display_url: string | null
  price_delta_gtq: string
  supplier: string
  lead_time_days: number | null
  product: number | null
  is_recommended: boolean
  order: number
}

export interface Selection {
  id: number
  project: number
  phase: number | null
  phase_name: string | null
  title: string
  category: SelectionCategory
  category_display: string
  location: string
  description: string
  due_date: string | null
  allowance_gtq: string | null
  status: SelectionStatus
  status_display: string
  order: number
  is_overdue: boolean
  chosen_option: number | null
  chosen_by_name: string | null
  chosen_at: string | null
  client_notes: string
  change_order: number | null
  change_order_number: number | null
  change_order_status: string | null
  published_at: string | null
  confirmed_at: string | null
  options: SelectionOption[]
  created_at: string
  updated_at: string
}

export type SelectionPayload = Partial<Pick<Selection,
  'title' | 'category' | 'location' | 'description' | 'due_date' | 'allowance_gtq' | 'phase' | 'order'>>

export interface SelectionOptionPayload {
  name: string
  description?: string
  price_delta_gtq?: string
  supplier?: string
  lead_time_days?: number | null
  image_url?: string
  is_recommended?: boolean
  image?: File | null
}

const selBase = (projectId: number) => `/api/projects/${projectId}/selections/`

export function getSelections(projectId: number): Promise<Selection[]> {
  return apiFetch<Selection[]>(selBase(projectId))
}

export function createSelection(projectId: number, data: SelectionPayload): Promise<Selection> {
  return apiFetch<Selection>(selBase(projectId), { method: 'POST', body: JSON.stringify(data) })
}

export function updateSelection(projectId: number, id: number, data: SelectionPayload): Promise<Selection> {
  return apiFetch<Selection>(`${selBase(projectId)}${id}/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteSelection(projectId: number, id: number): Promise<void> {
  return apiFetch<void>(`${selBase(projectId)}${id}/`, { method: 'DELETE' })
}

export function selectionAction(
  projectId: number, id: number, action: 'publish' | 'confirm' | 'reopen' | 'cancel',
): Promise<Selection> {
  return apiFetch<Selection>(`${selBase(projectId)}${id}/${action}/`, { method: 'POST' })
}

export function chooseSelectionOption(projectId: number, id: number, option: number, notes = ''): Promise<Selection> {
  return apiFetch<Selection>(`${selBase(projectId)}${id}/choose/`, {
    method: 'POST', body: JSON.stringify({ option, notes }),
  })
}

function optionFormData(data: Partial<SelectionOptionPayload>): FormData {
  const fd = new FormData()
  Object.entries(data).forEach(([k, v]) => {
    if (v === undefined || v === null) return
    if (k === 'image') { if (v instanceof File) fd.append('image', v); return }
    fd.append(k, typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v))
  })
  return fd
}

export function createSelectionOption(projectId: number, selectionId: number, data: SelectionOptionPayload): Promise<SelectionOption> {
  return apiFetch<SelectionOption>(`${selBase(projectId)}${selectionId}/options/`, { method: 'POST', body: optionFormData(data) })
}

export function updateSelectionOption(
  projectId: number, selectionId: number, optionId: number, data: Partial<SelectionOptionPayload>,
): Promise<SelectionOption> {
  return apiFetch<SelectionOption>(`${selBase(projectId)}${selectionId}/options/${optionId}/`, {
    method: 'PATCH', body: optionFormData(data),
  })
}

export function deleteSelectionOption(projectId: number, selectionId: number, optionId: number): Promise<void> {
  return apiFetch<void>(`${selBase(projectId)}${selectionId}/options/${optionId}/`, { method: 'DELETE' })
}

// ─── Cronograma ───────────────────────────────────────────────────────────────

export interface TimelinePhase {
  id: number
  name: string
  status: string
  status_display: string
  start_date: string | null
  end_date: string | null
  progress_pct: number
  tasks_total: number
  tasks_done: number
  is_late: boolean
}

export interface TimelineUpcoming {
  date: string
  kind: 'phase_start' | 'phase_end' | 'milestone' | 'selection' | 'meeting' | 'handover'
  title: string
  detail: string
  action_required: boolean
}

export interface ProjectTimeline {
  today: string
  project: {
    id: number; name: string; status: string
    start_date: string | null; estimated_end: string | null; adjusted_end: string | null
    schedule_days_added: number; actual_end: string | null; progress_pct: number; days_to_end: number | null
  }
  range: { start: string | null; end: string | null }
  phases: TimelinePhase[]
  milestones: { id: number; name: string; due_date: string | null; status: string; status_display: string; amount: string }[]
  selections: { id: number; title: string; due_date: string | null; status: string; status_display: string }[]
  meetings: { id: number; title: string; start: string; end: string; location: string }[]
  upcoming: TimelineUpcoming[]
}

export function getProjectTimeline(projectId: number): Promise<ProjectTimeline> {
  return apiFetch<ProjectTimeline>(`/api/projects/${projectId}/timeline/`)
}

// ─── Entrega y garantía ───────────────────────────────────────────────────────

export type HandoverStatus = 'planning' | 'walkthrough' | 'pending_signature' | 'signed'
export type ClaimStatus = 'submitted' | 'in_review' | 'scheduled' | 'resolved' | 'rejected'
export type ClaimUrgency = 'low' | 'normal' | 'urgent'

export interface Handover {
  id: number
  project: number
  status: HandoverStatus
  status_display: string
  walkthrough_at: string | null
  warranty_months: number
  delivered_on: string | null
  warranty_ends_on: string | null
  warranty_active: boolean
  notes: string
  company_signed_by_name: string | null
  company_signed_at: string | null
  client_signer_name: string
  client_signed_at: string | null
}

export interface HandoverPunchItem {
  id: number
  number: number
  description: string
  location: string
  status: 'open' | 'in_progress' | 'resolved' | 'closed'
  status_display: string
  priority: string
  photo_urls: string[]
  resolution_notes: string
  resolved_at: string | null
  created_at: string
  reported_by_client: boolean
}

export interface WarrantyClaim {
  id: number
  project: number
  number: number
  title: string
  description: string
  location: string
  urgency: ClaimUrgency
  urgency_display: string
  photo_urls: string[]
  status: ClaimStatus
  status_display: string
  within_warranty: boolean
  visit_at: string | null
  resolution_notes: string
  resolved_at: string | null
  created_by_name: string | null
  created_at: string
}

export interface ClientFeedback {
  id: number
  score: number
  comment: string
  allow_testimonial: boolean
  nps_group: 'promoter' | 'passive' | 'detractor'
  created_at: string
}

export interface HandoverState {
  handover: Handover | null
  punch_items: HandoverPunchItem[]
  open_punch_count: number
  warranty_claims: WarrantyClaim[]
  feedback: ClientFeedback | null
  can_edit: boolean
  project: { id: number; name: string; status: string }
}

const hBase = (projectId: number) => `/api/projects/${projectId}`

export function getHandover(projectId: number): Promise<HandoverState> {
  return apiFetch<HandoverState>(`${hBase(projectId)}/handover/`)
}

export function updateHandover(
  projectId: number,
  data: Partial<Pick<Handover, 'walkthrough_at' | 'warranty_months' | 'notes' | 'delivered_on'>>,
): Promise<HandoverState> {
  return apiFetch<HandoverState>(`${hBase(projectId)}/handover/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function markHandoverReady(projectId: number, force = false): Promise<HandoverState> {
  return apiFetch<HandoverState>(`${hBase(projectId)}/handover/ready/`, { method: 'POST', body: JSON.stringify({ force }) })
}

export function signHandover(projectId: number, signerName: string): Promise<HandoverState> {
  return apiFetch<HandoverState>(`${hBase(projectId)}/handover/sign/`, {
    method: 'POST', body: JSON.stringify({ signer_name: signerName, accept: true }),
  })
}

/** Descarga el acta (requiere el token, por eso no sirve un <a href> directo). */
export async function openHandoverPdf(projectId: number): Promise<void> {
  // La ventana se abre en el gesto del usuario (antes del await) para que no la bloquee el navegador.
  const win = typeof window !== 'undefined' ? window.open('', '_blank') : null
  try {
    const token = getAccessToken() ?? (await refreshAccessToken())
    const res = await fetch(`${API_URL}${hBase(projectId)}/handover/pdf/`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new Error('No se pudo descargar el acta')
    const url = URL.createObjectURL(await res.blob())
    if (win) { win.opener = null; win.location.href = url }
    else {
      const a = document.createElement('a')
      a.href = url; a.download = `acta-entrega-${projectId}.pdf`; a.click()
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    win?.close()
    throw e
  }
}

function photosForm(fields: Record<string, string | undefined>, photos: File[]): FormData {
  const fd = new FormData()
  Object.entries(fields).forEach(([k, v]) => { if (v) fd.append(k, v) })
  photos.forEach((f) => fd.append('photos', f))
  return fd
}

export function reportHandoverPunch(projectId: number, description: string, location: string, photos: File[]): Promise<HandoverState> {
  return apiFetch<HandoverState>(`${hBase(projectId)}/handover/punch/`, {
    method: 'POST', body: photosForm({ description, location }, photos),
  })
}

export function createWarrantyClaim(
  projectId: number,
  data: { title: string; description: string; location?: string; urgency: ClaimUrgency },
  photos: File[],
): Promise<WarrantyClaim> {
  return apiFetch<WarrantyClaim>(`${hBase(projectId)}/warranty-claims/`, {
    method: 'POST', body: photosForm(data, photos),
  })
}

export function updateWarrantyClaim(
  projectId: number, claimId: number,
  data: Partial<Pick<WarrantyClaim, 'status' | 'visit_at' | 'resolution_notes' | 'urgency'>>,
): Promise<WarrantyClaim> {
  return apiFetch<WarrantyClaim>(`${hBase(projectId)}/warranty-claims/${claimId}/`, {
    method: 'PATCH', body: JSON.stringify(data),
  })
}

export function submitFeedback(
  projectId: number, data: { score: number; comment: string; allow_testimonial: boolean },
): Promise<ClientFeedback> {
  return apiFetch<ClientFeedback>(`${hBase(projectId)}/feedback/`, { method: 'POST', body: JSON.stringify(data) })
}

export function submitReferral(
  projectId: number, data: { name: string; phone: string; email?: string; notes?: string },
): Promise<{ id: number; detail: string }> {
  return apiFetch(`${hBase(projectId)}/referrals/`, { method: 'POST', body: JSON.stringify(data) })
}

// ─── Configuración de empresa: datos legales y bancarios (solo admin) ────────

export interface CompanyLegal {
  legal_name: string
  tax_id: string
  legal_address: string
  legal_rep_name: string
  legal_rep_title: string
  bank_name: string
  bank_account_type: string
  bank_account_name: string
  bank_account_number: string
  payment_instructions: string
  updated_at?: string
}

export function getCompanyLegal(): Promise<CompanyLegal> {
  return apiFetch<CompanyLegal>('/api/settings/company/legal/')
}

export function updateCompanyLegal(data: Partial<CompanyLegal>): Promise<CompanyLegal> {
  return apiFetch<CompanyLegal>('/api/settings/company/legal/', { method: 'PATCH', body: JSON.stringify(data) })
}

// ─── Plantilla de contrato (ERP → Configuración de empresa) ──────────────────

export interface ContractTemplateData {
  id: number
  name: string
  body: string
  legal_status: 'pending' | 'approved'
  legal_status_display: string
  legal_notes: string
  legal_approved_by: string | null
  legal_approved_at: string | null
  updated_by: string | null
  updated_at: string
  contracts_count: number
  available_fields: string
  can_edit: boolean
  approval_reset?: boolean
}

export function getContractTemplate(): Promise<ContractTemplateData> {
  return apiFetch<ContractTemplateData>('/api/contracts/template/')
}

export function updateContractTemplate(data: Partial<Pick<ContractTemplateData, 'name' | 'body' | 'legal_notes'>>): Promise<ContractTemplateData> {
  return apiFetch<ContractTemplateData>('/api/contracts/template/', { method: 'PATCH', body: JSON.stringify(data) })
}

export function reviewContractTemplate(action: 'approve' | 'revoke', notes: string): Promise<ContractTemplateData> {
  return apiFetch<ContractTemplateData>(`/api/contracts/template/${action}/`, { method: 'POST', body: JSON.stringify({ notes }) })
}

/** Abre el PDF de vista previa (texto sin guardar incluido). Ventana abierta en el gesto del usuario. */
export async function previewContractTemplate(body?: string, projectId?: number): Promise<void> {
  const win = typeof window !== 'undefined' ? window.open('', '_blank') : null
  try {
    const token = getAccessToken() ?? (await refreshAccessToken())
    const res = await fetch(`${API_URL}/api/contracts/template/preview/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ body, project: projectId }),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error((err as any).detail ?? 'No se pudo generar la vista previa')
    }
    const url = URL.createObjectURL(await res.blob())
    if (win) { win.opener = null; win.location.href = url }
    else { const a = document.createElement('a'); a.href = url; a.download = 'vista-previa-contrato.pdf'; a.click() }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    win?.close()
    throw e
  }
}

// ─── Contratos ────────────────────────────────────────────────────────────────

export type ContractStatus = 'draft' | 'sent' | 'signed' | 'superseded' | 'cancelled'

export interface Contract {
  id: number
  project: number
  number: string
  version: number
  status: ContractStatus
  status_display: string
  legal_draft: boolean
  amount: string
  pdf_url: string | null
  missing_fields: string[]
  requires_legalization: boolean
  legalization_notes: string
  sent_at: string | null
  company_signed_by_name: string | null
  company_signed_at: string | null
  client_signer_name: string
  client_signed_at: string | null
  sent_pdf_sha256: string
  created_by_name: string | null
  created_at: string
}

export interface ContractTerms {
  amount: string
  amount_source?: string
  quote_number: string
  start_date: string
  end_date: string
  warranty_months: number
  additional_terms: string
}

export interface ContractList {
  results: Contract[]
  template: { name: string; legal_status: 'pending' | 'approved'; legal_status_display: string }
  suggested_terms?: ContractTerms
}

const cBase = (projectId: number) => `/api/projects/${projectId}/contracts/`

export function getContracts(projectId: number): Promise<ContractList> {
  return apiFetch<ContractList>(cBase(projectId))
}

export function generateContract(
  projectId: number, terms: Partial<ContractTerms> & { replace_signed?: boolean },
): Promise<Contract> {
  return apiFetch<Contract>(cBase(projectId), { method: 'POST', body: JSON.stringify(terms) })
}

export function contractAction(projectId: number, id: number, action: 'send' | 'cancel'): Promise<Contract> {
  return apiFetch<Contract>(`${cBase(projectId)}${id}/${action}/`, { method: 'POST' })
}

export function updateContract(
  projectId: number, id: number, data: Partial<Pick<Contract, 'requires_legalization' | 'legalization_notes'>>,
): Promise<Contract> {
  return apiFetch<Contract>(`${cBase(projectId)}${id}/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function signContract(projectId: number, id: number, signerName: string): Promise<Contract> {
  return apiFetch<Contract>(`${cBase(projectId)}${id}/sign/`, {
    method: 'POST', body: JSON.stringify({ signer_name: signerName, accept: true }),
  })
}

export function getDashboardSummary(): Promise<DashboardSummary> {
  return apiFetch<DashboardSummary>(`/api/dashboard/summary/`)
}

export function markInboxProjectRead(projectId: number): Promise<{ updated: number }> {
  return apiFetch(`/api/messages/inbox/${projectId}/read/`, { method: 'POST' })
}

// ─── Hitos ────────────────────────────────────────────────────────────────────

export function getMilestones(projectId: number): Promise<PaymentMilestone[]> {
  // El endpoint devuelve lista directa (no paginada en este caso)
  return apiFetch<PaymentMilestone[]>(
    `/api/projects/${projectId}/milestones/`,
  ).then((res: any) => res.results ?? res)
}

export function approveMilestone(
  projectId: number,
  milestoneId: number,
  notes = '',
): Promise<PaymentMilestone> {
  return apiFetch<PaymentMilestone>(
    `/api/projects/${projectId}/milestones/${milestoneId}/approve/`,
    { method: 'POST', body: JSON.stringify({ notes }) },
  )
}

// ─── ERP — Proyectos ──────────────────────────────────────────────────────────

export interface CreateProjectPayload {
  name: string
  client: number
  project_type: string
  status: string
  address?: string
  city?: string
  department?: string
  start_date?: string | null
  estimated_end?: string | null
  total_budget_gtq: string
  description?: string
  cover_photo_url?: string
}

export function createProject(data: CreateProjectPayload): Promise<ProjectDetail> {
  return apiFetch<ProjectDetail>('/api/projects/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateProject(id: number, data: Partial<CreateProjectPayload>): Promise<ProjectDetail> {
  return apiFetch<ProjectDetail>(`/api/projects/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

/** Archiva (true) o restaura (false) un proyecto. Solo admin / director de proyecto. */
export function archiveProject(id: number, archived: boolean): Promise<ProjectList> {
  return apiFetch<ProjectList>(`/api/projects/${id}/archive/`, {
    method: 'POST',
    body: JSON.stringify({ archived }),
  })
}

/**
 * Elimina un proyecto (solo admin). Si tiene registros asociados el backend responde 409:
 * el error lleva `status === 409` y `data.blockers` = { etiqueta: cantidad }.
 */
export function deleteProject(id: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${id}/`, { method: 'DELETE' })
}

export function uploadProjectCover(id: number, file: File): Promise<ProjectDetail> {
  const form = new FormData()
  form.append('cover_photo', file)
  return apiFetch<ProjectDetail>(`/api/projects/${id}/cover/`, {
    method: 'POST',
    body: form,
  })
}

// ─── ERP — Bitácora ───────────────────────────────────────────────────────────

export interface CreateProgressPayload {
  date: string
  progress_pct: number
  weather?: string
  temperature?: number | null
  labor_count?: number
  activities?: string[]
  materials?: string[]
  notes?: string
  phase?: number | null
}

export function createProgressUpdate(
  projectId: number,
  data: CreateProgressPayload,
): Promise<ProgressUpdate> {
  return apiFetch<ProgressUpdate>(`/api/projects/${projectId}/progress/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// ─── ERP — Hitos ──────────────────────────────────────────────────────────────

export interface CreateMilestonePayload {
  name: string
  description?: string
  order?: number
  amount_gtq: string
  progress_required_pct?: number
  due_date?: string | null
  phase?: number | null
  notes?: string
}

export function createMilestone(
  projectId: number,
  data: CreateMilestonePayload,
): Promise<PaymentMilestone> {
  return apiFetch<PaymentMilestone>(`/api/projects/${projectId}/milestones/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function uploadMilestoneEvidence(
  projectId: number,
  milestoneId: number,
  photoUrl: string,
  caption = '',
): Promise<MilestoneEvidence> {
  return apiFetch<MilestoneEvidence>(
    `/api/projects/${projectId}/milestones/${milestoneId}/evidence/`,
    { method: 'POST', body: JSON.stringify({ photo_url: photoUrl, caption }) },
  )
}

export function markMilestonePaid(
  projectId: number,
  milestoneId: number,
): Promise<PaymentMilestone> {
  return apiFetch<PaymentMilestone>(
    `/api/projects/${projectId}/milestones/${milestoneId}/mark_paid/`,
    { method: 'POST' },
  )
}

// ─── ERP — Clientes ───────────────────────────────────────────────────────────

export interface ClientListItem {
  id: number
  name: string
  email: string
  phone: string
  company: string
  nit: string
  address: string
  avatar_url: string | null
  portal_user: number | null
  preferred_language: string
  preferred_currency: string
  created_at: string
  updated_at: string
}

export type ClientPayload = Pick<ClientListItem, 'name' | 'email' | 'phone' | 'company' | 'nit' | 'address'>

export function getClients(search?: string): Promise<PaginatedResponse<ClientListItem>> {
  const q = search ? `?search=${encodeURIComponent(search)}` : ''
  return apiFetch<PaginatedResponse<ClientListItem>>(`/api/projects/clients/${q}`)
}

export function createClient(data: ClientPayload): Promise<ClientListItem> {
  return apiFetch<ClientListItem>('/api/projects/clients/', { method: 'POST', body: JSON.stringify(data) })
}

export function updateClient(id: number, data: Partial<ClientPayload>): Promise<ClientListItem> {
  return apiFetch<ClientListItem>(`/api/projects/clients/${id}/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteClient(id: number): Promise<void> {
  return apiFetch<void>(`/api/projects/clients/${id}/`, { method: 'DELETE' })
}

export async function uploadClientAvatar(id: number, file: File): Promise<ClientListItem> {
  const token = getAccessToken()
  const form = new FormData()
  form.append('avatar', file)
  const res = await fetch(`${API_URL}/api/projects/clients/${id}/avatar/`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error((err as any).detail ?? `Error ${res.status}`) }
  return res.json()
}

export function logoutERP() {
  clearTokens()
  if (typeof window !== 'undefined') window.location.href = '/erp/login'
}

// ─── Company Settings ─────────────────────────────────────────────────────────

export async function updateCompanySettings(data: { name?: string; tagline?: string }) {
  return apiFetch<{ name: string; tagline: string; logo_url: string | null; logo_light_url: string | null }>('/api/settings/company/', {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function uploadCompanyLogo(variant: 'dark' | 'light', file: File) {
  const token = getAccessToken()
  const form  = new FormData()
  form.append('logo', file)
  const url = variant === 'dark' ? '/api/settings/company/logo/' : '/api/settings/company/logo-light/'
  const res = await fetch(`${API_URL}${url}`, {
    method:  'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body:    form,
  })
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error((e as any).detail ?? `Error ${res.status}`) }
  return res.json()
}

// ─── Project Notes ────────────────────────────────────────────────────────────

export interface ProjectNote {
  id:           number
  body:         string
  author:       number | null
  author_name:  string
  author_avatar: string | null
  created_at:   string
  updated_at:   string
}

export function getProjectNotes(projectId: number): Promise<ProjectNote[]> {
  return apiFetch<{ results: ProjectNote[] } | ProjectNote[]>(`/api/projects/${projectId}/notes/`)
    .then(r => (Array.isArray(r) ? r : r.results))
}

export function createProjectNote(projectId: number, body: string): Promise<ProjectNote> {
  return apiFetch<ProjectNote>(`/api/projects/${projectId}/notes/`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  })
}

export function updateProjectNote(projectId: number, noteId: number, body: string): Promise<ProjectNote> {
  return apiFetch<ProjectNote>(`/api/projects/${projectId}/notes/${noteId}/`, {
    method: 'PATCH',
    body: JSON.stringify({ body }),
  })
}

export function deleteProjectNote(projectId: number, noteId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/notes/${noteId}/`, { method: 'DELETE' })
}

// ─── ERP — RFIs ───────────────────────────────────────────────────────────────

export type RFIStatusValue = 'open' | 'in_review' | 'answered' | 'closed'
export type RFIPriorityValue = 'low' | 'medium' | 'high' | 'urgent'

export interface RFI {
  id: number
  project: number
  phase: number | null
  number: number
  subject: string
  description: string
  submitted_by: number | null
  submitted_by_name: string | null
  assigned_to: number | null
  assigned_to_name: string | null
  status: RFIStatusValue
  priority: RFIPriorityValue
  due_date: string | null
  answer: string
  answered_by: number | null
  answered_by_name: string | null
  answered_at: string | null
  attachments: string[]
  created_at: string
  updated_at: string
}

export function getRFIs(projectId: number): Promise<PaginatedResponse<RFI>> {
  return apiFetch<PaginatedResponse<RFI>>(
    `/api/projects/${projectId}/rfis/?page_size=50`,
  ).then((res: any) => res.results !== undefined ? res : { count: res.length, next: null, previous: null, results: res })
}

export function createRFI(
  projectId: number,
  data: { subject: string; description: string; priority?: string; due_date?: string | null; phase?: number | null },
): Promise<RFI> {
  return apiFetch<RFI>(`/api/projects/${projectId}/rfis/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function answerRFI(
  projectId: number,
  rfiId: number,
  answer: string,
): Promise<RFI> {
  return apiFetch<RFI>(`/api/projects/${projectId}/rfis/${rfiId}/answer/`, {
    method: 'POST',
    body: JSON.stringify({ answer }),
  })
}

export function updateRFI(
  projectId: number,
  rfiId: number,
  data: Partial<{ subject: string; description: string; priority: string; due_date: string | null; status: RFIStatusValue }>,
): Promise<RFI> {
  return apiFetch<RFI>(`/api/projects/${projectId}/rfis/${rfiId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteRFI(projectId: number, rfiId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/rfis/${rfiId}/`, { method: 'DELETE' })
}

// ─── ERP — Órdenes de cambio ──────────────────────────────────────────────────

export type ChangeOrderStatusValue = 'draft' | 'submitted' | 'in_review' | 'approved' | 'rejected' | 'withdrawn'

export interface ChangeOrderApprovalData {
  id: number
  status: string
  company_approved_by: number | null
  company_approved_by_name: string | null
  company_approved_at: string | null
  company_notes: string
  client_approved_at: string | null
  client_notes: string
}

export interface ChangeOrder {
  id: number
  project: number
  phase: number | null
  number: number
  title: string
  description: string
  reason: string
  amount_gtq: string
  schedule_days_impact: number
  requested_by: number | null
  requested_by_name: string | null
  status: ChangeOrderStatusValue
  submitted_at: string | null
  company_notes: string
  client_notes: string
  approval: ChangeOrderApprovalData | null
  created_at: string
  updated_at: string
}

export function getChangeOrders(projectId: number): Promise<ChangeOrder[]> {
  return apiFetch<any>(`/api/projects/${projectId}/change-orders/?page_size=50`)
    .then((res: any) => res.results ?? res)
}

export function createChangeOrder(
  projectId: number,
  data: {
    title: string
    description: string
    reason: string
    amount_gtq: string
    schedule_days_impact?: number
    phase?: number | null
  },
): Promise<ChangeOrder> {
  return apiFetch<ChangeOrder>(`/api/projects/${projectId}/change-orders/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function submitChangeOrder(projectId: number, coId: number): Promise<ChangeOrder> {
  return apiFetch<ChangeOrder>(`/api/projects/${projectId}/change-orders/${coId}/submit/`, {
    method: 'POST',
  })
}

export function approveChangeOrder(
  projectId: number,
  coId: number,
  notes = '',
  asClient = false,
): Promise<ChangeOrder> {
  return apiFetch<ChangeOrder>(`/api/projects/${projectId}/change-orders/${coId}/approve/`, {
    method: 'POST',
    body: JSON.stringify({ notes, ...(asClient && { approve_as_client: true }) }),
  })
}

export function updateChangeOrder(
  projectId: number,
  coId: number,
  data: Partial<{ title: string; description: string; reason: string; amount_gtq: string; schedule_days_impact: number; phase: number | null }>,
): Promise<ChangeOrder> {
  return apiFetch<ChangeOrder>(`/api/projects/${projectId}/change-orders/${coId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteChangeOrder(projectId: number, coId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/change-orders/${coId}/`, { method: 'DELETE' })
}

export function rejectChangeOrder(
  projectId: number,
  coId: number,
  notes = '',
): Promise<ChangeOrder> {
  return apiFetch<ChangeOrder>(`/api/projects/${projectId}/change-orders/${coId}/reject/`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  })
}

// ─── ERP — Gastos ─────────────────────────────────────────────────────────────

export type ExpenseStatusValue = 'pending' | 'approved' | 'rejected' | 'reimbursed'

export interface Expense {
  id: number
  project: number
  phase: number | null
  category: string
  description: string
  amount_gtq: string
  receipt_url: string
  expense_date: string
  submitted_by: number | null
  submitted_by_name: string | null
  approved_by: number | null
  approved_by_name: string | null
  approved_at: string | null
  status: ExpenseStatusValue
  notes: string
  created_at: string
  updated_at: string
}

export function getExpenses(projectId: number): Promise<Expense[]> {
  return apiFetch<any>(`/api/projects/${projectId}/expenses/?page_size=100`)
    .then((res: any) => res.results ?? res)
}

export function createExpense(
  projectId: number,
  data: {
    category: string
    description: string
    amount_gtq: string
    expense_date: string
    receipt_url?: string
    notes?: string
    phase?: number | null
  },
): Promise<Expense> {
  return apiFetch<Expense>(`/api/projects/${projectId}/expenses/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function approveExpense(projectId: number, expenseId: number): Promise<Expense> {
  return apiFetch<Expense>(`/api/projects/${projectId}/expenses/${expenseId}/approve/`, {
    method: 'POST',
  })
}

export function updateExpense(
  projectId: number,
  expenseId: number,
  data: Partial<{ category: string; description: string; amount_gtq: string; expense_date: string; receipt_url: string; notes: string }>,
): Promise<Expense> {
  return apiFetch<Expense>(`/api/projects/${projectId}/expenses/${expenseId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteExpense(projectId: number, expenseId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/expenses/${expenseId}/`, { method: 'DELETE' })
}

// ─── ERP — Facturas ───────────────────────────────────────────────────────────

export type InvoiceStatusValue = 'draft' | 'sent' | 'viewed' | 'paid' | 'overdue' | 'cancelled'

export interface Invoice {
  id: number
  project: number
  milestone: number | null
  invoice_number: string
  title: string
  description: string
  amount_gtq: string
  tax_percentage: string
  total_with_tax: number
  issue_date: string
  due_date: string | null
  paid_at: string | null
  status: InvoiceStatusValue
  notes: string
  created_by: number | null
  created_by_name: string | null
  is_overdue: boolean
  created_at: string
  updated_at: string
}

export function getInvoices(projectId: number): Promise<Invoice[]> {
  return apiFetch<any>(`/api/projects/${projectId}/invoices/?page_size=100`)
    .then((res: any) => res.results ?? res)
}

export function createInvoice(
  projectId: number,
  data: {
    invoice_number: string
    title: string
    amount_gtq: string
    issue_date: string
    description?: string
    tax_percentage?: string
    due_date?: string | null
    milestone?: number | null
    notes?: string
  },
): Promise<Invoice> {
  return apiFetch<Invoice>(`/api/projects/${projectId}/invoices/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function markInvoicePaid(projectId: number, invoiceId: number): Promise<Invoice> {
  return apiFetch<Invoice>(`/api/projects/${projectId}/invoices/${invoiceId}/mark-paid/`, {
    method: 'POST',
  })
}

export function updateInvoice(
  projectId: number,
  invoiceId: number,
  data: Partial<{ invoice_number: string; title: string; amount_gtq: string; tax_percentage: string; issue_date: string; due_date: string | null; description: string; notes: string }>,
): Promise<Invoice> {
  return apiFetch<Invoice>(`/api/projects/${projectId}/invoices/${invoiceId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteInvoice(projectId: number, invoiceId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/invoices/${invoiceId}/`, { method: 'DELETE' })
}

// ─── ERP — Equipo ─────────────────────────────────────────────────────────────

export interface TeamMember {
  id: number
  email: string
  first_name: string
  last_name: string
  full_name: string
  role: string
  phone: string
  avatar_url: string
  is_active: boolean
  created_at: string
}

export function getUsers(): Promise<TeamMember[]> {
  return apiFetch<any>('/api/users/?page_size=100')
    .then((res: any) => res.results ?? res)
}

export function createUser(data: {
  email: string
  first_name: string
  last_name: string
  role: string
  phone?: string
  password: string
}): Promise<TeamMember> {
  return apiFetch<TeamMember>('/api/users/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateUser(id: number, data: Partial<TeamMember>): Promise<TeamMember> {
  return apiFetch<TeamMember>(`/api/users/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

// ─── ERP — Inventario ─────────────────────────────────────────────────────────

export interface InventoryCategory {
  id: number
  name: string
  description: string
  color: string
  tracks_stock: boolean
  created_at: string
}

export interface Product {
  id: number
  name: string
  description: string
  sku: string | null
  category: number | null
  category_name: string | null
  unit: string
  unit_display: string
  unit_price_gtq: string
  stock_quantity: string
  min_stock_alert: string
  supplier_name: string
  supplier_contact: string
  is_active: boolean
  is_low_stock: boolean
  created_at: string
  updated_at: string
}

export interface StockMovement {
  id: number
  product: number
  product_name: string
  project: number | null
  movement_type: 'in' | 'out' | 'adjustment'
  quantity: string
  unit_price_gtq: string | null
  notes: string
  reference_number: string
  performed_by: number | null
  performed_by_name: string | null
  created_at: string
}

export function getInventoryCategories(): Promise<InventoryCategory[]> {
  return apiFetch<any>('/api/inventory/categories/')
    .then((res: any) => res.results ?? res)
}

export function createInventoryCategory(data: { name: string; description?: string; color?: string; tracks_stock?: boolean }): Promise<InventoryCategory> {
  return apiFetch<InventoryCategory>('/api/inventory/categories/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateInventoryCategory(id: number, data: { name?: string; description?: string; color?: string; tracks_stock?: boolean }): Promise<InventoryCategory> {
  return apiFetch<InventoryCategory>(`/api/inventory/categories/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteInventoryCategory(id: number): Promise<void> {
  return apiFetch<void>(`/api/inventory/categories/${id}/`, { method: 'DELETE' })
}

export function getProducts(params?: { category?: number; is_active?: boolean; search?: string }): Promise<Product[]> {
  const qs = new URLSearchParams()
  if (params?.category) qs.set('category', String(params.category))
  if (params?.is_active !== undefined) qs.set('is_active', String(params.is_active))
  if (params?.search) qs.set('search', params.search)
  qs.set('page_size', '100')
  return apiFetch<any>(`/api/inventory/products/?${qs.toString()}`)
    .then((res: any) => res.results ?? res)
}

export function createProduct(data: {
  name: string
  description?: string
  sku?: string
  category?: number | null
  unit: string
  unit_price_gtq: string
  min_stock_alert?: string
  supplier_name?: string
  supplier_contact?: string
}): Promise<Product> {
  return apiFetch<Product>('/api/inventory/products/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateProduct(id: number, data: Partial<Parameters<typeof createProduct>[0]>): Promise<Product> {
  return apiFetch<Product>(`/api/inventory/products/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteProduct(id: number): Promise<void> {
  return apiFetch<void>(`/api/inventory/products/${id}/`, { method: 'DELETE' })
}

// ─── Import rows type ─────────────────────────────────────────────────────────

export interface ImportRow {
  row:              number
  action:           'create' | 'update'
  errors:           string[]
  valid:            boolean
  name:             string
  sku:              string | null
  description:      string
  category:         string
  category_new:     boolean
  unit:             string
  unit_price_gtq:   string
  stock_quantity:   string
  min_stock_alert:  string
  supplier_name:    string
  supplier_contact: string
}

export interface ImportPreviewResponse {
  total:   number
  valid:   number
  invalid: number
  rows:    ImportRow[]
}

export interface ImportConfirmResponse {
  created: number
  updated: number
  skipped: number
  errors:  { row: number; error: string }[]
}

export function getInventoryImportTemplate(): string {
  const base = process.env.NEXT_PUBLIC_API_URL ?? ''
  return `${base}/api/inventory/products/import/template/`
}

export async function previewInventoryImport(file: File): Promise<ImportPreviewResponse> {
  const form = new FormData()
  form.append('file', file)
  const token = sessionStorage.getItem('erp_access')
  const base  = process.env.NEXT_PUBLIC_API_URL ?? ''
  const res   = await fetch(`${base}/api/inventory/products/import/preview/`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.error ?? `Error ${res.status}`)
  }
  return res.json()
}

export function confirmInventoryImport(rows: ImportRow[]): Promise<ImportConfirmResponse> {
  return apiFetch<ImportConfirmResponse>('/api/inventory/products/import/confirm/', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  })
}

export function bulkDeleteProducts(ids: number[]): Promise<{ deleted: number }> {
  return apiFetch<{ deleted: number }>('/api/inventory/products/bulk-delete/', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  })
}

export function getStockMovements(params?: { product?: number; movement_type?: string }): Promise<StockMovement[]> {
  const qs = new URLSearchParams()
  if (params?.product) qs.set('product', String(params.product))
  if (params?.movement_type) qs.set('movement_type', params.movement_type)
  qs.set('page_size', '50')
  return apiFetch<any>(`/api/inventory/movements/?${qs.toString()}`)
    .then((res: any) => res.results ?? res)
}

export function createStockMovement(data: {
  product: number
  movement_type: 'in' | 'out' | 'adjustment'
  quantity: string
  unit_price_gtq?: string
  project?: number | null
  notes?: string
  reference_number?: string
}): Promise<StockMovement> {
  return apiFetch<StockMovement>('/api/inventory/movements/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// ─── ERP — Proveedores ────────────────────────────────────────────────────────

export type SupplierCategory =
  | 'materials'
  | 'equipment'
  | 'subcontractor'
  | 'services'
  | 'tools'
  | 'transport'
  | 'other'

export interface Supplier {
  id: number
  name: string
  category: SupplierCategory
  category_display: string
  contact_person: string
  email: string
  phone: string
  nit: string
  address: string
  website: string
  notes: string
  rating: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export function getSuppliers(params?: { category?: SupplierCategory; is_active?: boolean; search?: string }): Promise<Supplier[]> {
  const qs = new URLSearchParams()
  if (params?.category) qs.set('category', params.category)
  if (params?.is_active !== undefined) qs.set('is_active', String(params.is_active))
  if (params?.search) qs.set('search', params.search)
  qs.set('page_size', '100')
  return apiFetch<any>(`/api/suppliers/?${qs.toString()}`)
    .then((res: any) => res.results ?? res)
}

export function createSupplier(data: {
  name: string
  category?: SupplierCategory
  contact_person?: string
  email?: string
  phone?: string
  nit?: string
  address?: string
  website?: string
  notes?: string
  rating?: number
}): Promise<Supplier> {
  return apiFetch<Supplier>('/api/suppliers/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateSupplier(id: number, data: Partial<Omit<Supplier, 'id' | 'created_at' | 'updated_at' | 'category_display'>>): Promise<Supplier> {
  return apiFetch<Supplier>(`/api/suppliers/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteSupplier(id: number): Promise<void> {
  return apiFetch<void>(`/api/suppliers/${id}/`, { method: 'DELETE' })
}

// ─── ERP — Documentos ─────────────────────────────────────────────────────────

export type DocumentType = 'contract' | 'blueprint' | 'specification' | 'report' | 'permit' | 'render' | 'as_built' | 'warranty' | 'manual' | 'other'

export interface ProjectDocument {
  has_file?: boolean
  id: number
  project: number
  phase: number | null
  document_type: DocumentType
  title: string
  description: string
  file_url: string
  file_name: string
  file_size_kb: number | null
  version: string
  uploaded_by: number | null
  uploaded_by_name: string | null
  tags: string[]
  is_archived: boolean
  visible_to_client: boolean
  created_at: string
  updated_at: string
}

// ─── Contactos del proyecto ───────────────────────────────────────────────────

export interface ProjectContact {
  id: number
  project: number
  name: string
  role: string
  company: string
  email: string
  phone: string
  avatar_url: string
  resolved_avatar_url?: string
  order: number
  created_at: string
  updated_at: string
}

export function getProjectContacts(projectId: number): Promise<ProjectContact[]> {
  return apiFetch<{ results: ProjectContact[] }>(`/api/projects/${projectId}/contacts/`)
    .then(r => r.results)
}

export function createProjectContact(projectId: number, data: Omit<ProjectContact, 'id' | 'project' | 'created_at' | 'updated_at'>): Promise<ProjectContact> {
  return apiFetch<ProjectContact>(`/api/projects/${projectId}/contacts/`, { method: 'POST', body: JSON.stringify(data) })
}

export function updateProjectContact(projectId: number, contactId: number, data: Partial<ProjectContact>): Promise<ProjectContact> {
  return apiFetch<ProjectContact>(`/api/projects/${projectId}/contacts/${contactId}/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteProjectContact(projectId: number, contactId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/contacts/${contactId}/`, { method: 'DELETE' })
}

export async function uploadContactAvatar(projectId: number, contactId: number, file: File): Promise<ProjectContact> {
  const token = getAccessToken()
  const form = new FormData()
  form.append('avatar', file)
  const res = await fetch(`${API_URL}/api/projects/${projectId}/contacts/${contactId}/avatar/`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error((err as any).detail ?? `Error ${res.status}`)
  }
  return res.json()
}

export function getDocuments(projectId: number, params?: { document_type?: DocumentType; is_archived?: boolean }): Promise<ProjectDocument[]> {
  const qs = new URLSearchParams()
  if (params?.document_type) qs.set('document_type', params.document_type)
  if (params?.is_archived !== undefined) qs.set('is_archived', String(params.is_archived))
  qs.set('page_size', '100')
  return apiFetch<any>(`/api/projects/${projectId}/documents/?${qs.toString()}`)
    .then((res: any) => res.results ?? res)
}

/** Convierte los datos de un documento en FormData cuando incluyen un archivo. */
function documentBody(data: Record<string, unknown>): BodyInit {
  if (!(data.file instanceof File)) return JSON.stringify(data)
  const fd = new FormData()
  Object.entries(data).forEach(([k, v]) => {
    if (v === undefined || v === null) return
    if (v instanceof File) fd.append(k, v)
    else if (Array.isArray(v)) v.forEach((x) => fd.append(k, String(x)))
    else fd.append(k, typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v))
  })
  return fd
}

export function createDocument(projectId: number, data: {
  title: string
  document_type: DocumentType
  /** Enlace externo (si no se sube archivo) */
  file_url?: string
  /** Archivo a subir (PDF, imagen, Word, Excel, DWG/DXF · máx. 25 MB) */
  file?: File | null
  file_name?: string
  description?: string
  version?: string
  tags?: string[]
  phase?: number | null
  visible_to_client?: boolean
}): Promise<ProjectDocument> {
  return apiFetch<ProjectDocument>(`/api/projects/${projectId}/documents/`, {
    method: 'POST',
    body: documentBody(data),
  })
}

export function updateDocument(
  projectId: number, docId: number,
  data: Partial<ProjectDocument> & { file?: File | null },
): Promise<ProjectDocument> {
  return apiFetch<ProjectDocument>(`/api/projects/${projectId}/documents/${docId}/`, {
    method: 'PATCH',
    body: documentBody(data as Record<string, unknown>),
  })
}

export function deleteDocument(projectId: number, docId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/documents/${docId}/`, { method: 'DELETE' })
}

// ─── ERP — Submittals ─────────────────────────────────────────────────────────

export type SubmittalStatus =
  | 'pending' | 'submitted' | 'in_review'
  | 'approved' | 'approved_with_comments' | 'rejected' | 'resubmit'

export interface Submittal {
  id: number
  project: number
  phase: number | null
  number: number
  title: string
  description: string
  submitted_by: number | null
  submitted_by_name: string | null
  reviewed_by: number | null
  reviewed_by_name: string | null
  status: SubmittalStatus
  file_url: string
  review_notes: string
  review_date: string | null
  created_at: string
  updated_at: string
}

export function getSubmittals(projectId: number): Promise<Submittal[]> {
  return apiFetch<any>(`/api/projects/${projectId}/submittals/?page_size=100`)
    .then((res: any) => res.results ?? res)
}

export function createSubmittal(projectId: number, data: {
  title: string
  description?: string
  file_url?: string
  phase?: number | null
}): Promise<Submittal> {
  return apiFetch<Submittal>(`/api/projects/${projectId}/submittals/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function reviewSubmittal(projectId: number, submittalId: number, status: SubmittalStatus, notes: string): Promise<Submittal> {
  return apiFetch<Submittal>(`/api/projects/${projectId}/submittals/${submittalId}/review/`, {
    method: 'POST',
    body: JSON.stringify({ status, review_notes: notes }),
  })
}

// ─── ERP — Punch List ─────────────────────────────────────────────────────────

export type PunchItemStatus   = 'open' | 'in_progress' | 'resolved' | 'closed'
export type PunchItemPriority = 'low' | 'medium' | 'high' | 'critical'
export type PunchItemCategory = 'correction' | 'observation' | 'non_conformity' | 'risk' | 'other'

export interface PunchItem {
  id: number
  project: number
  phase: number | null
  number: number
  description: string
  location: string
  assigned_to: number | null
  assigned_to_name: string | null
  created_by: number | null
  created_by_name: string | null
  status: PunchItemStatus
  priority: PunchItemPriority
  category: PunchItemCategory
  photo_urls: string[]
  resolution_notes: string
  due_date: string | null
  resolved_at: string | null
  created_at: string
  updated_at: string
}

export function getPunchItems(projectId: number, params?: { status?: PunchItemStatus; priority?: PunchItemPriority }): Promise<PunchItem[]> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.priority) qs.set('priority', params.priority)
  qs.set('page_size', '100')
  return apiFetch<any>(`/api/projects/${projectId}/punchitems/?${qs.toString()}`)
    .then((res: any) => res.results ?? res)
}

export function createPunchItem(projectId: number, data: {
  description: string
  location?: string
  priority?: PunchItemPriority
  category?: PunchItemCategory
  due_date?: string | null
  phase?: number | null
  assigned_to?: number | null
}): Promise<PunchItem> {
  return apiFetch<PunchItem>(`/api/projects/${projectId}/punchitems/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function resolvePunchItem(projectId: number, itemId: number, resolution_notes: string): Promise<PunchItem> {
  return apiFetch<PunchItem>(`/api/projects/${projectId}/punchitems/${itemId}/resolve/`, {
    method: 'POST',
    body: JSON.stringify({ resolution_notes }),
  })
}

export function updatePunchItem(projectId: number, itemId: number, data: Partial<Pick<PunchItem, 'status' | 'assigned_to' | 'due_date'>>): Promise<PunchItem> {
  return apiFetch<PunchItem>(`/api/projects/${projectId}/punchitems/${itemId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

// ─── Tasks ────────────────────────────────────────────────────────────────────

export type TaskStatus   = 'pending' | 'in_progress' | 'review' | 'done' | 'blocked' | 'cancelled'
export type TaskPriority = 'low' | 'medium' | 'high' | 'critical' | 'urgent'

export interface Task {
  id: number
  project: number
  phase: number | null
  phase_name: string | null
  title: string
  description: string
  assigned_to: number | null
  assigned_to_name: string | null
  created_by: number | null
  created_by_name: string | null
  status: TaskStatus
  priority: TaskPriority
  due_date: string | null
  completed_at: string | null
  is_overdue: boolean
  created_at: string
  updated_at: string
}

export async function getTasks(projectId: number, params?: { status?: TaskStatus; priority?: TaskPriority }): Promise<Task[]> {
  const qs = new URLSearchParams()
  if (params?.status)   qs.set('status', params.status)
  if (params?.priority) qs.set('priority', params.priority)
  const q = qs.toString()
  const res = await apiFetch<Task[] | PaginatedResponse<Task>>(`/api/projects/${projectId}/tasks/${q ? `?${q}` : ''}`)
  return Array.isArray(res) ? res : res.results
}

export function createTask(
  projectId: number,
  data: { title: string; description?: string; assigned_to?: number | null; phase?: number | null; priority?: TaskPriority; due_date?: string | null },
): Promise<Task> {
  return apiFetch<Task>(`/api/projects/${projectId}/tasks/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateTask(projectId: number, taskId: number, data: Partial<Pick<Task, 'title' | 'description' | 'status' | 'priority' | 'assigned_to' | 'due_date' | 'phase'>>): Promise<Task> {
  return apiFetch<Task>(`/api/projects/${projectId}/tasks/${taskId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteTask(projectId: number, taskId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/tasks/${taskId}/`, { method: 'DELETE' })
}

// ─── ERP — Trabajadores ──────────────────────────────────────────────────────

export type WorkerStatus   = 'active' | 'inactive'
export type WorkerPosition =
  | 'peon' | 'oficial' | 'maestro_obras' | 'albanil' | 'electricista'
  | 'fontanero' | 'soldador' | 'carpintero' | 'supervisor' | 'otro'

export interface Worker {
  id: number
  first_name: string
  last_name: string
  full_name: string
  avatar_url: string | null
  dpi: string
  phone: string
  emergency_contact_name: string
  emergency_contact_phone: string
  position: WorkerPosition
  daily_rate_gtq: string
  hire_date: string | null
  status: WorkerStatus
  current_project: number | null
  current_project_name: string | null
  notes: string
  current_month_gross: number
  current_month_days: number
  current_month_cost: number
  total_days_worked: number
  created_at: string
  updated_at: string
}

export interface WorkLog {
  id: number
  worker: number
  project: number
  project_name: string | null
  date: string
  start_time: string | null   // "HH:MM:SS"
  end_time: string | null     // "HH:MM:SS"
  regular_hours: string
  overtime_hours: string
  notes: string
  regular_pay: number
  overtime_pay: number
  gross_pay: number
  igss_patronal: number
  total_cost: number
  created_at: string
}

export function getWorkers(params?: { status?: WorkerStatus; position?: WorkerPosition; current_project?: number; search?: string }): Promise<Worker[]> {
  const qs = new URLSearchParams()
  if (params?.status)          qs.set('status', params.status)
  if (params?.position)        qs.set('position', params.position)
  if (params?.current_project) qs.set('current_project', String(params.current_project))
  if (params?.search)          qs.set('search', params.search)
  qs.set('page_size', '200')
  return apiFetch<any>(`/api/workers/?${qs.toString()}`)
    .then((res: any) => res.results ?? res)
}

export function getWorker(id: number): Promise<Worker> {
  return apiFetch<Worker>(`/api/workers/${id}/`)
}

export function createWorker(data: {
  first_name: string
  last_name: string
  dpi?: string
  phone?: string
  emergency_contact_name?: string
  emergency_contact_phone?: string
  position: WorkerPosition
  daily_rate_gtq: string
  hire_date?: string | null
  status?: WorkerStatus
  current_project?: number | null
  notes?: string
}): Promise<Worker> {
  return apiFetch<Worker>('/api/workers/', { method: 'POST', body: JSON.stringify(data) })
}

export function updateWorker(id: number, data: Partial<Parameters<typeof createWorker>[0]>): Promise<Worker> {
  return apiFetch<Worker>(`/api/workers/${id}/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteWorker(id: number): Promise<void> {
  return apiFetch<void>(`/api/workers/${id}/`, { method: 'DELETE' })
}

export function getWorkLogs(workerId: number): Promise<WorkLog[]> {
  return apiFetch<any>(`/api/workers/${workerId}/logs/?page_size=100`)
    .then((res: any) => res.results ?? res)
}

export function createWorkLog(workerId: number, data: {
  project: number
  date: string
  start_time?: string | null
  end_time?: string | null
  regular_hours?: string
  overtime_hours?: string
  notes?: string
}): Promise<WorkLog> {
  return apiFetch<WorkLog>(`/api/workers/${workerId}/logs/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function deleteWorkLog(workerId: number, logId: number): Promise<void> {
  return apiFetch<void>(`/api/workers/${workerId}/logs/${logId}/`, { method: 'DELETE' })
}

export async function uploadWorkerAvatar(workerId: number, file: File): Promise<Worker> {
  const token = getAccessToken()
  const form  = new FormData()
  form.append('avatar', file)
  const res = await fetch(`${API_URL}/api/workers/${workerId}/avatar/`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error((err as any).detail ?? `Error ${res.status}`)
  }
  return res.json()
}

// ─── CRM ─────────────────────────────────────────────────────────────────────

export type LeadSourceValue =
  | 'instagram' | 'facebook' | 'meta_ads' | 'linkedin'
  | 'youtube' | 'tiktok' | 'organic_search' | 'referral'
  | 'widget' | 'direct' | 'other'

export type ServiceTypeValue =
  | 'construction' | 'renovation' | 'kitchens_baths' | 'commercial' | 'residential' | 'other'

export type LeadStatusValue = 'active' | 'won' | 'lost' | 'archived'

export type ActivityTypeValue =
  | 'note' | 'call' | 'email' | 'meeting' | 'stage_change' | 'conversion'

export interface PipelineStage {
  id: number
  pipeline: number
  name: string
  order: number
  color: string
  is_won: boolean
  is_lost: boolean
  leads_count: number
  created_at: string
  updated_at: string
}

export interface Pipeline {
  id: number
  name: string
  description: string
  is_default: boolean
  stages: PipelineStage[]
  created_at: string
  updated_at: string
}

export interface LeadActivity {
  id: number
  lead: number
  activity_type: ActivityTypeValue
  content: string
  user: number | null
  user_name: string | null
  created_at: string
}

export type LeadTierValue = 'hot' | 'warm' | 'cold'

export interface Lead {
  id: number
  pipeline: number
  stage: number
  stage_name: string
  stage_color: string
  full_name: string
  email: string
  phone: string
  company: string
  city: string
  source: LeadSourceValue
  service_type: ServiceTypeValue
  status: LeadStatusValue
  estimated_value_gtq: string | null
  notes: string
  lead_score: number | null
  lead_tier: LeadTierValue | null
  assigned_to: number | null
  assigned_to_name: string | null
  converted_project: number | null
  converted_project_name: string | null
  converted_at: string | null
  days_in_stage: number
  activities: LeadActivity[]
  created_at: string
  updated_at: string
}

// Pipelines
export function getPipelines(): Promise<Pipeline[]> {
  return apiFetch<{ results: Pipeline[] } | Pipeline[]>('/api/crm/pipelines/')
    .then(r => (Array.isArray(r) ? r : r.results))
}

export function createPipeline(data: { name: string; description?: string; is_default?: boolean }): Promise<Pipeline> {
  return apiFetch<Pipeline>('/api/crm/pipelines/', { method: 'POST', body: JSON.stringify(data) })
}

export function updatePipeline(id: number, data: Partial<{ name: string; description: string; is_default: boolean }>): Promise<Pipeline> {
  return apiFetch<Pipeline>(`/api/crm/pipelines/${id}/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deletePipeline(id: number): Promise<void> {
  return apiFetch<void>(`/api/crm/pipelines/${id}/`, { method: 'DELETE' })
}

// Stages (nested under pipeline)
export function createStage(pipelineId: number, data: { name: string; order?: number; color?: string; is_won?: boolean; is_lost?: boolean }): Promise<PipelineStage> {
  return apiFetch<PipelineStage>(`/api/crm/pipelines/${pipelineId}/stages/`, { method: 'POST', body: JSON.stringify(data) })
}

export function updateStage(pipelineId: number, stageId: number, data: Partial<{ name: string; order: number; color: string; is_won: boolean; is_lost: boolean }>): Promise<PipelineStage> {
  return apiFetch<PipelineStage>(`/api/crm/pipelines/${pipelineId}/stages/${stageId}/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteStage(pipelineId: number, stageId: number): Promise<void> {
  return apiFetch<void>(`/api/crm/pipelines/${pipelineId}/stages/${stageId}/`, { method: 'DELETE' })
}

export function reorderStages(pipelineId: number, orderedIds: number[]): Promise<PipelineStage[]> {
  return apiFetch<PipelineStage[]>(`/api/crm/pipelines/${pipelineId}/stages/reorder/`, {
    method: 'POST',
    body: JSON.stringify({ order: orderedIds }),
  })
}

// Leads
export function getLeads(params?: { pipeline?: number; stage?: number; status?: string; search?: string }): Promise<Lead[]> {
  const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : ''
  return apiFetch<{ results: Lead[] } | Lead[]>(`/api/crm/leads/${qs}`)
    .then(r => (Array.isArray(r) ? r : r.results))
}

export function createLead(data: Partial<Lead>): Promise<Lead> {
  return apiFetch<Lead>('/api/crm/leads/', { method: 'POST', body: JSON.stringify(data) })
}

export function updateLead(id: number, data: Partial<Lead>): Promise<Lead> {
  return apiFetch<Lead>(`/api/crm/leads/${id}/`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteLead(id: number): Promise<void> {
  return apiFetch<void>(`/api/crm/leads/${id}/`, { method: 'DELETE' })
}

export function moveLead(leadId: number, stageId: number): Promise<Lead> {
  return apiFetch<Lead>(`/api/crm/leads/${leadId}/move/`, {
    method: 'POST',
    body: JSON.stringify({ stage: stageId }),
  })
}

export function convertLead(leadId: number, projectId: number): Promise<Lead> {
  return apiFetch<Lead>(`/api/crm/leads/${leadId}/convert/`, {
    method: 'POST',
    body: JSON.stringify({ project_id: projectId }),
  })
}

export function createLeadActivity(leadId: number, data: { activity_type: ActivityTypeValue; content: string }): Promise<LeadActivity> {
  return apiFetch<LeadActivity>(`/api/crm/leads/${leadId}/activities/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// ─── Cotizaciones ─────────────────────────────────────────────────────────────

export type QuoteStatus   = 'draft' | 'sent' | 'changes_requested' | 'approved' | 'rejected'
export type QuoteCategory = 'materials' | 'labor' | 'equipment' | 'other'

export interface StockAlert {
  line_description: string
  product_name:     string
  required:         number
  available:        number
  unit:             string
  shortage:         number
}

export interface QuoteLineItem {
  id?:           number
  product_id?:   number | null
  product_name?: string | null
  category:      QuoteCategory
  description:   string
  quantity:      number
  unit:          string
  unit_display?: string
  unit_price:    number
  subtotal?:     number
  order:         number
}

export interface QuoteTemplate {
  id:              number
  name:            string
  description:     string
  created_by:      number | null
  created_by_name: string | null
  created_at:      string
  updated_at:      string
  line_items:      Omit<QuoteLineItem, 'id' | 'subtotal'>[]
}

export interface Quote {
  id:              number
  project:         number
  revision:        number
  quote_number:    string
  status:          QuoteStatus
  valid_until:    string | null
  notes:          string
  discount_pct:   string
  tax_pct:        string
  client_comment: string
  created_by:     number | null
  created_by_name: string | null
  sent_at:        string | null
  decided_at:     string | null
  created_at:     string
  updated_at:     string
  line_items:     QuoteLineItem[]
  subtotal_amount: number
  discount_amount: number
  tax_amount:     number
  total_amount:   number
  stock_alerts?:  StockAlert[]
}

export function getProjectQuotes(projectId: number): Promise<Quote[]> {
  return apiFetch<Quote[] | { results: Quote[] }>(`/api/projects/${projectId}/quotes/`)
    .then(r => Array.isArray(r) ? r : r.results)
}

export function createProjectQuote(projectId: number, data: Partial<Omit<Quote, 'id' | 'project' | 'revision' | 'status' | 'created_by' | 'created_by_name' | 'sent_at' | 'decided_at' | 'created_at' | 'updated_at' | 'subtotal_amount' | 'discount_amount' | 'tax_amount' | 'total_amount'>>): Promise<Quote> {
  return apiFetch<Quote>(`/api/projects/${projectId}/quotes/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateProjectQuote(projectId: number, quoteId: number, data: Partial<Omit<Quote, 'id' | 'project' | 'revision' | 'status' | 'created_by' | 'created_by_name' | 'sent_at' | 'decided_at' | 'created_at' | 'updated_at' | 'subtotal_amount' | 'discount_amount' | 'tax_amount' | 'total_amount'>>): Promise<Quote> {
  return apiFetch<Quote>(`/api/projects/${projectId}/quotes/${quoteId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteProjectQuote(projectId: number, quoteId: number): Promise<void> {
  return apiFetch<void>(`/api/projects/${projectId}/quotes/${quoteId}/`, { method: 'DELETE' })
}

export function sendProjectQuote(projectId: number, quoteId: number): Promise<Quote> {
  return apiFetch<Quote>(`/api/projects/${projectId}/quotes/${quoteId}/send/`, { method: 'POST' })
}

export function approveProjectQuote(projectId: number, quoteId: number): Promise<Quote> {
  return apiFetch<Quote>(`/api/projects/${projectId}/quotes/${quoteId}/approve/`, { method: 'POST' })
}

export function requestChangesProjectQuote(projectId: number, quoteId: number, comment: string): Promise<Quote> {
  return apiFetch<Quote>(`/api/projects/${projectId}/quotes/${quoteId}/request_changes/`, {
    method: 'POST',
    body: JSON.stringify({ comment }),
  })
}

export function rejectProjectQuote(projectId: number, quoteId: number, comment: string): Promise<Quote> {
  return apiFetch<Quote>(`/api/projects/${projectId}/quotes/${quoteId}/reject/`, {
    method: 'POST',
    body: JSON.stringify({ comment }),
  })
}

export async function downloadQuotePDF(projectId: number, quoteId: number): Promise<void> {
  let token = getAccessToken()
  if (!token) token = await refreshAccessToken()

  async function fetchPDF(t: string | null) {
    return fetch(`${API_URL}/api/projects/${projectId}/quotes/${quoteId}/pdf/`, {
      headers: t ? { Authorization: `Bearer ${t}` } : {},
    })
  }

  let res = await fetchPDF(token)

  if (res.status === 401) {
    const newToken = await refreshAccessToken()
    if (!newToken) throw new Error('No autenticado')
    res = await fetchPDF(newToken)
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try { const j = await res.json(); detail = j.detail ?? JSON.stringify(j) } catch {}
    throw new Error(detail)
  }

  const blob = await res.blob()
  openBlob(blob)
}

function openBlob(blob: Blob) {
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank')
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

// ─── Quote Templates ─────────────────────────────────────────────────────────

export function getQuoteTemplates(): Promise<QuoteTemplate[]> {
  return apiFetch<QuoteTemplate[] | { results: QuoteTemplate[] }>('/api/projects/quote-templates/')
    .then(r => Array.isArray(r) ? r : r.results)
}

export function createQuoteTemplate(data: Pick<QuoteTemplate, 'name' | 'description' | 'line_items'>): Promise<QuoteTemplate> {
  return apiFetch<QuoteTemplate>('/api/projects/quote-templates/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateQuoteTemplate(id: number, data: Partial<Pick<QuoteTemplate, 'name' | 'description' | 'line_items'>>): Promise<QuoteTemplate> {
  return apiFetch<QuoteTemplate>(`/api/projects/quote-templates/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteQuoteTemplate(id: number): Promise<void> {
  return apiFetch<void>(`/api/projects/quote-templates/${id}/`, { method: 'DELETE' })
}

// ─── Design Studio ────────────────────────────────────────────────────────────

export type SessionTypeValue  = 'new_construction' | 'remodel'
export type ArchStyleValue    = 'modern' | 'minimalist' | 'mediterranean' | 'industrial' | 'rustic' | 'contemporary' | 'colonial'
export type ProjectTypeValue  = 'house' | 'apartment' | 'commercial' | 'office' | 'other'
export type SessionStatusValue = 'pending' | 'generating' | 'completed' | 'failed'
export type ModelKeyValue     = 'flux_schnell_fal' | 'flux_pro_fal' | 'dalle3_openai' | 'flux_schnell_hf'

export interface AvailableModel {
  key:         ModelKeyValue
  label:       string
  is_free:     boolean
  description: string
}

export interface DesignSession {
  id:                 number
  session_type:       SessionTypeValue
  style:              ArchStyleValue
  project_type:       ProjectTypeValue
  floors:             number | null
  extra_description:  string
  features:           DesignFeatures
  num_designs:        number
  model_key:          ModelKeyValue
  input_images:       string[]
  input_images_urls:  string[]
  renders:            string[]
  renders_urls:       string[]
  saved_documents?:   SavedRenderDocument[]
  status:             SessionStatusValue
  error_message:      string
  prompt_used:        string
  lead:               number | null
  created_at:         string
  updated_at:         string
}

export interface DesignFeatures {
  area_m2?:   number
  bedrooms?:  number
  bathrooms?: number
  garage?:    number
  amenities?: string[]
  materials?: string[]
  palette?:   string
  setting?:   string
  view?:      string
  lighting?:  string
  space?:     string
}

export type DesignFeatureGroup = 'amenities' | 'materials' | 'palette' | 'setting' | 'view' | 'lighting' | 'space'

export interface DesignOptions {
  max_designs: number
  features:    Record<DesignFeatureGroup, { value: string; label: string }[]>
}

export function getDesignOptions(): Promise<DesignOptions> {
  return apiFetch<DesignOptions>('/api/design-studio/options/')
}

export function getDesignModels(): Promise<AvailableModel[]> {
  return apiFetch<AvailableModel[]>('/api/design-studio/models/')
}

export function generateDesign(formData: FormData): Promise<DesignSession> {
  return apiFetch<DesignSession>('/api/design-studio/generate/', {
    method: 'POST',
    body:   formData,
  })
}

export function getDesignSession(id: number): Promise<DesignSession> {
  return apiFetch<DesignSession>(`/api/design-studio/sessions/${id}/`)
}

export interface SavedRenderDocument {
  render_index:      number
  document:          number
  project:           number
  project_name:      string
  visible_to_client: boolean
}

export interface DesignSaveProject {
  id:          number
  name:        string
  client_name: string
  suggested:   boolean
}

export function getDesignSaveProjects(sessionId?: number): Promise<DesignSaveProject[]> {
  const qs = sessionId ? `?session=${sessionId}` : ''
  return apiFetch<DesignSaveProject[]>(`/api/design-studio/projects/${qs}`)
}

export function saveRenderToProject(sessionId: number, data: {
  render_index:       number
  project:            number
  title?:             string
  description?:       string
  visible_to_client?: boolean
}): Promise<{ document: number; project: number; project_name: string; render_index: number; visible_to_client: boolean }> {
  return apiFetch(`/api/design-studio/sessions/${sessionId}/save-to-project/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function getDesignSessions(): Promise<DesignSession[]> {
  return apiFetch<DesignSession[]>('/api/design-studio/sessions/')
}

// ─── Scheduling ───────────────────────────────────────────────────────────────

export type EventType =
  | 'meeting_client' | 'supplier_visit' | 'site_inspection'
  | 'supervisor_visit' | 'call' | 'other'

export type EventStatus     = 'scheduled' | 'confirmed' | 'cancelled' | 'completed'
export type ClientApproval  = 'pending' | 'approved' | 'rejected'

export interface CalendarEvent {
  id:                       number
  title:                    string
  description:              string
  event_type:               EventType
  event_type_display:       string
  location:                 string
  start_datetime:           string
  end_datetime:             string
  project:                  number | null
  project_name:             string | null
  lead:                     number | null
  lead_name:                string | null
  created_by:               number | null
  created_by_name:          string | null
  attendee_ids:             number[]
  status:                   EventStatus
  status_display:           string
  is_client_meeting:        boolean
  client_approval:          ClientApproval
  client_approval_display:  string
  client_notes:             string
  created_at:               string
  updated_at:               string
}

export interface CalendarEventPayload {
  title:             string
  description?:      string
  event_type:        EventType
  location?:         string
  start_datetime:    string
  end_datetime:      string
  project?:          number | null
  lead?:             number | null
  attendees?:        number[]
  status?:           EventStatus
  is_client_meeting?: boolean
}

export function getEvents(params?: {
  event_type?: EventType
  status?: EventStatus
  is_client_meeting?: boolean
  project?: number
  lead?: number
}): Promise<CalendarEvent[]> {
  const qs = new URLSearchParams()
  if (params?.event_type)         qs.set('event_type', params.event_type)
  if (params?.status)             qs.set('status', params.status)
  if (params?.is_client_meeting !== undefined) qs.set('is_client_meeting', String(params.is_client_meeting))
  if (params?.project)            qs.set('project', String(params.project))
  if (params?.lead)               qs.set('lead', String(params.lead))
  const q = qs.toString()
  return apiFetch<CalendarEvent[] | { results: CalendarEvent[] }>(`/api/scheduling/events/${q ? `?${q}` : ''}`)
    .then(r => Array.isArray(r) ? r : r.results)
}

export function getUpcomingEvents(limit = 5): Promise<CalendarEvent[]> {
  return apiFetch<CalendarEvent[]>(`/api/scheduling/events/upcoming/?limit=${limit}`)
}

export function createEvent(data: CalendarEventPayload): Promise<CalendarEvent> {
  return apiFetch<CalendarEvent>('/api/scheduling/events/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function updateEvent(id: number, data: Partial<CalendarEventPayload>): Promise<CalendarEvent> {
  return apiFetch<CalendarEvent>(`/api/scheduling/events/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export function deleteEvent(id: number): Promise<void> {
  return apiFetch<void>(`/api/scheduling/events/${id}/`, { method: 'DELETE' })
}

export function cancelEvent(id: number): Promise<CalendarEvent> {
  return apiFetch<CalendarEvent>(`/api/scheduling/events/${id}/cancel/`, { method: 'POST' })
}

export function completeEvent(id: number): Promise<CalendarEvent> {
  return apiFetch<CalendarEvent>(`/api/scheduling/events/${id}/complete/`, { method: 'POST' })
}

export function clientApproveEvent(id: number, notes = ''): Promise<CalendarEvent> {
  return apiFetch<CalendarEvent>(`/api/scheduling/events/${id}/client-approve/`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  })
}

export function clientRejectEvent(id: number, notes = ''): Promise<CalendarEvent> {
  return apiFetch<CalendarEvent>(`/api/scheduling/events/${id}/client-reject/`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  })
}
