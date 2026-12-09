'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Menu, Loader2, AlertCircle, MessageSquare, Send, Search, ArrowLeft, Plus, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import ERPSidebar from '@/components/erp/ERPSidebar'
import ERPAvatar from '@/components/erp/ERPAvatar'
import {
  getMe, getMyProjects, getMessageInbox, markInboxProjectRead,
  getProjectMessages, sendProjectMessage,
  type User, type ProjectList, type InboxConversation, type ProjectMessage,
} from '@/lib/api'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fmtTime(iso: string) {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function fmtDate(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return fmtTime(iso)
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`
}

/** Aplana mensajes de primer nivel + respuestas en orden cronológico. */
function flatten(msgs: ProjectMessage[]): ProjectMessage[] {
  return msgs
    .flatMap(m => [m, ...(m.replies ?? [])])
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
}

function notifyRead() {
  window.dispatchEvent(new Event('erp:messages-read'))
}

export default function MensajesPage() {
  const [user, setUser]               = useState<User | null>(null)
  const [projects, setProjects]       = useState<ProjectList[]>([])
  const [inbox, setInbox]             = useState<InboxConversation[]>([])
  const [loading, setLoading]         = useState(true)
  const [error, setError]             = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [search, setSearch]           = useState('')
  const [showNew, setShowNew]         = useState(false)

  const [activeId, setActiveId]       = useState<number | null>(null)
  const [messages, setMessages]       = useState<ProjectMessage[]>([])
  const [msgLoading, setMsgLoading]   = useState(false)
  const [input, setInput]             = useState('')
  const [sending, setSending]         = useState(false)
  const bottomRef                     = useRef<HTMLDivElement>(null)
  const lastCountRef                  = useRef(0)

  const initials = user
    ? `${user.first_name?.[0] ?? ''}${user.last_name?.[0] ?? ''}`.toUpperCase() || 'ST'
    : 'ST'

  // ── Carga inicial ──────────────────────────────────────────────────────────
  const loadInbox = useCallback(async () => {
    const res = await getMessageInbox()
    setInbox(res.results)
  }, [])

  useEffect(() => {
    async function load() {
      try {
        const me = await getMe()
        if (me.role === 'client_portal') { window.location.href = '/portal'; return }
        setUser(me)
        const [, projRes] = await Promise.all([loadInbox(), getMyProjects()])
        setProjects(projRes.results)

        const qp = new URLSearchParams(window.location.search).get('project')
        if (qp) setActiveId(Number(qp))
      } catch (e: any) {
        if (e.message !== 'Sesión expirada') setError(e.message ?? 'Error al cargar mensajes')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [loadInbox])

  // Polling de la bandeja
  useEffect(() => {
    const id = setInterval(() => { loadInbox().catch(() => {}) }, 20_000)
    return () => clearInterval(id)
  }, [loadInbox])

  // ── Conversación activa ────────────────────────────────────────────────────
  const loadConversation = useCallback(async (projectId: number, markRead: boolean) => {
    const msgs = flatten(await getProjectMessages(projectId))
    setMessages(msgs)
    if (markRead) {
      const { updated } = await markInboxProjectRead(projectId)
      if (updated > 0) {
        setInbox(prev => prev.map(c => c.project_id === projectId ? { ...c, unread_count: 0 } : c))
        notifyRead()
      }
    }
  }, [])

  useEffect(() => {
    if (activeId == null) return
    let alive = true
    setMsgLoading(true)
    setMessages([])
    lastCountRef.current = 0
    loadConversation(activeId, true)
      .catch((e: any) => { if (alive) toast.error(e.message ?? 'Error al cargar la conversación') })
      .finally(() => { if (alive) setMsgLoading(false) })

    const url = new URL(window.location.href)
    url.searchParams.set('project', String(activeId))
    window.history.replaceState(null, '', url)

    const id = setInterval(() => {
      if (document.visibilityState === 'visible') loadConversation(activeId, true).catch(() => {})
    }, 10_000)
    return () => { alive = false; clearInterval(id) }
  }, [activeId, loadConversation])

  // Auto-scroll solo cuando llegan mensajes nuevos
  useEffect(() => {
    if (messages.length !== lastCountRef.current) {
      lastCountRef.current = messages.length
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages])

  async function handleSend(e: React.FormEvent) {
    e.preventDefault()
    const body = input.trim()
    if (!body || activeId == null || sending) return
    setSending(true)
    setInput('')
    try {
      await sendProjectMessage(activeId, body)
      await loadConversation(activeId, false)
      await loadInbox()
    } catch (err: any) {
      setInput(body)
      toast.error(err.message ?? 'No se pudo enviar el mensaje')
    } finally {
      setSending(false)
    }
  }

  // ── Derivados ──────────────────────────────────────────────────────────────
  const q = search.trim().toLowerCase()
  const filteredInbox = inbox.filter(c =>
    !q || c.project_name.toLowerCase().includes(q) || c.client_name.toLowerCase().includes(q),
  )
  const inboxIds = new Set(inbox.map(c => c.project_id))
  const startable = projects.filter(p => !inboxIds.has(p.id))
  const activeConv = inbox.find(c => c.project_id === activeId)
  const activeProject = projects.find(p => p.id === activeId)
  const activeName   = activeConv?.project_name ?? activeProject?.name ?? 'Conversación'
  const activeClient = activeConv?.client_name ?? activeProject?.client_name ?? ''

  if (loading) return (
    <div className="min-h-screen bg-[#131D28] flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <Loader2 size={32} className="animate-spin text-[#FF6B35]" />
        <p className="text-sm text-[#8A95A5]">Cargando mensajes…</p>
      </div>
    </div>
  )

  return (
    <div className="h-screen bg-[#131D28] flex overflow-hidden">
      <ERPSidebar
        currentPage="mensajes"
        userName={user?.full_name}
        userInitials={initials}
        userAvatarUrl={user?.avatar_url}
        open={sidebarOpen}
        onToggle={() => setSidebarOpen(!sidebarOpen)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar */}
        <header className="h-16 bg-[#1A2530] border-b border-[#27384A] flex items-center px-6 gap-4 flex-shrink-0">
          <button className="md:hidden text-[#8A95A5]" onClick={() => setSidebarOpen(true)}>
            <Menu size={20} />
          </button>
          <p className="flex-1 text-sm font-medium text-[#F0EDE8]" style={{ fontFamily: 'Montserrat, sans-serif' }}>
            Mensajes de clientes
          </p>
          <div className="flex items-center gap-2.5">
            <ERPAvatar avatarUrl={user?.avatar_url} initials={initials} size="md" />
            <span className="hidden sm:block text-xs text-[#8A95A5]">{user?.full_name ?? 'Staff'}</span>
          </div>
        </header>

        {error && (
          <div className="m-6 flex items-center gap-3 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-sm text-red-400">
            <AlertCircle size={16} /> {error}
          </div>
        )}

        <div className="flex-1 min-h-0 flex">
          {/* ── Lista de conversaciones ── */}
          <section className={cn(
            'w-full md:w-80 lg:w-96 border-r border-[#27384A] bg-[#1A2530] flex flex-col min-h-0',
            activeId != null && 'hidden md:flex',
          )}>
            <div className="p-4 space-y-3 border-b border-[#27384A]">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8A95A5]" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Buscar proyecto o cliente…"
                  className="w-full bg-[#131D28] border border-[#27384A] rounded-lg pl-9 pr-3 py-2 text-sm text-[#F0EDE8] placeholder-[#8A95A5] focus:outline-none focus:border-[#FF6B35]/60"
                />
              </div>
              {startable.length > 0 && (
                showNew ? (
                  <select
                    autoFocus
                    defaultValue=""
                    onChange={e => { if (e.target.value) { setActiveId(Number(e.target.value)); setShowNew(false) } }}
                    onBlur={() => setShowNew(false)}
                    className="w-full bg-[#131D28] border border-[#27384A] rounded-lg px-3 py-2 text-sm text-[#F0EDE8] focus:outline-none focus:border-[#FF6B35]/60"
                  >
                    <option value="" disabled>Elegir proyecto…</option>
                    {startable.map(p => (
                      <option key={p.id} value={p.id}>{p.name}{p.client_name ? ` — ${p.client_name}` : ''}</option>
                    ))}
                  </select>
                ) : (
                  <button
                    onClick={() => setShowNew(true)}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#27384A] text-xs text-[#8A95A5] hover:text-[#F0EDE8] hover:border-[#FF6B35]/40 transition-colors"
                  >
                    <Plus size={13} /> Escribir a un cliente
                  </button>
                )
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {filteredInbox.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <MessageSquare size={28} className="mx-auto text-[#8A95A5]" />
                  <p className="text-sm text-[#8A95A5]">
                    {q ? 'Sin resultados.' : 'Aún no hay mensajes de clientes.'}
                  </p>
                </div>
              ) : filteredInbox.map(c => {
                const isActive = c.project_id === activeId
                const unread   = c.unread_count > 0
                return (
                  <button
                    key={c.project_id}
                    onClick={() => setActiveId(c.project_id)}
                    className={cn(
                      'w-full text-left px-4 py-3 border-b border-[#27384A] transition-colors',
                      isActive ? 'bg-[#FF6B35]/10' : 'hover:bg-[#1F2D3A]',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className={cn('flex-1 truncate text-sm', unread ? 'font-semibold text-[#F0EDE8]' : 'text-[#C5CDD8]')}>
                        {c.project_name}
                      </span>
                      <span className="text-[10px] text-[#8A95A5] flex-shrink-0" style={{ fontFamily: 'Space Mono, monospace' }}>
                        {fmtDate(c.last_message_at)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="flex-1 truncate text-xs text-[#8A95A5]">
                        {c.last_message
                          ? `${c.last_message.author_is_client ? '' : 'Equipo: '}${c.last_message.body}`
                          : ''}
                      </span>
                      {unread && (
                        <span
                          className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#FF6B35] text-[10px] font-bold text-white flex items-center justify-center flex-shrink-0"
                          style={{ fontFamily: 'Space Mono, monospace' }}
                        >
                          {c.unread_count}
                        </span>
                      )}
                    </div>
                    {c.client_name && (
                      <p className="mt-1 text-[10px] uppercase tracking-wider text-[#8A95A5]">{c.client_name}</p>
                    )}
                  </button>
                )
              })}
            </div>
          </section>

          {/* ── Conversación ── */}
          <section className={cn('flex-1 min-w-0 flex flex-col min-h-0', activeId == null && 'hidden md:flex')}>
            {activeId == null ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center p-8">
                <MessageSquare size={36} className="text-[#8A95A5]" />
                <p className="text-sm text-[#8A95A5]">Selecciona una conversación para ver los mensajes del cliente.</p>
              </div>
            ) : (
              <>
                <div className="h-14 px-4 border-b border-[#27384A] flex items-center gap-3 flex-shrink-0">
                  <button className="md:hidden text-[#8A95A5]" onClick={() => setActiveId(null)}>
                    <ArrowLeft size={18} />
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[#F0EDE8] truncate" style={{ fontFamily: 'Montserrat, sans-serif' }}>{activeName}</p>
                    {activeClient && <p className="text-[11px] text-[#8A95A5] truncate">{activeClient}</p>}
                  </div>
                  <a
                    href={`/erp/proyectos/${activeId}`}
                    className="flex items-center gap-1.5 text-xs text-[#8A95A5] hover:text-[#FF6B35] transition-colors"
                  >
                    <ExternalLink size={13} /> <span className="hidden sm:inline">Ver proyecto</span>
                  </a>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {msgLoading ? (
                    <div className="flex justify-center py-10"><Loader2 size={22} className="animate-spin text-[#FF6B35]" /></div>
                  ) : messages.length === 0 ? (
                    <p className="text-center text-sm text-[#8A95A5] py-10">No hay mensajes todavía. Escribe el primero.</p>
                  ) : messages.map(msg => {
                    const fromClient = !!msg.author_is_client
                    const isOwn = msg.author === user?.id
                    return (
                      <div key={msg.id} className={cn('flex flex-col gap-1', fromClient ? 'items-start' : 'items-end')}>
                        <span className={cn('text-[11px] font-semibold px-1', fromClient ? 'text-[#8A95A5]' : 'text-[#FF6B35]')}>
                          {isOwn ? 'Tú' : msg.author_name}{fromClient && ' · Cliente'}
                        </span>
                        <div
                          className={cn(
                            'max-w-[78%] px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words',
                            fromClient
                              ? 'bg-[#27384A] text-[#F0EDE8] rounded-2xl rounded-bl-sm'
                              : 'bg-[#FF6B35] text-[#1A2530] rounded-2xl rounded-br-sm',
                          )}
                        >
                          {msg.body}
                        </div>
                        <span className="text-[10px] text-[#8A95A5] px-1" style={{ fontFamily: 'Space Mono, monospace' }}>
                          {fmtTime(msg.created_at)} · {fmtDate(msg.created_at)}
                        </span>
                      </div>
                    )
                  })}
                  <div ref={bottomRef} />
                </div>

                <form onSubmit={handleSend} className="p-4 border-t border-[#27384A] flex gap-3 items-end flex-shrink-0">
                  <textarea
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(e as any) }
                    }}
                    rows={1}
                    placeholder="Responder al cliente…  (Shift+Enter para nueva línea)"
                    className="flex-1 resize-none max-h-40 bg-[#131D28] border border-[#27384A] rounded-xl px-4 py-2.5 text-sm text-[#F0EDE8] placeholder-[#8A95A5] focus:outline-none focus:border-[#FF6B35]/60"
                  />
                  <button
                    type="submit"
                    disabled={!input.trim() || sending}
                    className="h-10 w-10 flex items-center justify-center rounded-xl bg-[#FF6B35] text-white disabled:opacity-40 hover:bg-[#FF6B35]/90 transition-colors flex-shrink-0"
                    title="Enviar"
                  >
                    {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
