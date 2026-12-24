import { useState, useEffect } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { getVisitorsByCheckCount, getServices, registerAttendance, patchMember, setWelcomeKit } from '../../data/mockData.js'
import MemberAutocomplete from '../../components/shared/MemberAutocomplete.jsx'
import Modal from '../../components/ui/Modal.jsx'
import { UserCheck, Clock, CalendarPlus, CheckCircle2, Edit2, Phone, Gift } from 'lucide-react'

const COLUMN_META = {
    1: { label: '1ª asistencia', color: '#2696D2', bg: '#E8F4FC' },
    2: { label: '2ª asistencia', color: '#E8A838', bg: '#FFF3CD' },
    3: { label: '3ª asistencia', color: '#9B59B6', bg: '#F3E8FB' },
    4: { label: '4ª asistencia', color: '#13CD68', bg: '#E1F9EC' },
    done: { label: 'Miembros etapa 1 completa', color: '#1B2A4A', bg: '#E5E9F2' },
}

const COLUMNS = [1, 2, 3, 4, 'done']
const EMPTY_BUCKETS = { 1: [], 2: [], 3: [], 4: [], done: [] }

const MEMBER_TYPES = ['Visitante', 'Miembro Activo', 'Miembro Inactivo', 'Servidor', 'Líder', 'Pastor']
// Bienvenida no nombra servidores, líderes ni pastores (ver firestore.rules).
const BIENVENIDA_MEMBER_TYPES = ['Visitante', 'Miembro Activo', 'Miembro Inactivo']
const CIVIL_STATUSES = ['Soltero', 'Casado', 'Viudo', 'Divorciado']
const EDIT_FIELDS = ['full_name', 'phone', 'email', 'birth_date', 'gender', 'civil_status', 'member_type']

const SERVICE_TYPE_LABELS = { sunday: 'Domingo', thursday: 'Jueves', 'buena-tierra': 'Buena Tierra' }

const INPUT_CLASS = 'w-full px-4 py-2.5 rounded-xl border-2 border-gray-100 bg-white focus:outline-none focus:border-[#2696D2] text-sm'

function formatDate(iso) {
    if (!iso) return ''
    return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short' })
}

function formatServiceOption(service) {
    const [year, month, day] = service.service_date.split('-').map(Number)
    const date = new Date(year, month - 1, day)
    const dateLabel = date.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
    const typeLabel = SERVICE_TYPE_LABELS[service.service_type || 'sunday'] || service.service_type
    return `${typeLabel} · ${dateLabel} — ${service.name}`
}

export default function NuevosPage() {
    const { user } = useAuth()
    const [buckets, setBuckets] = useState(EMPTY_BUCKETS)
    const [services, setServices] = useState([])
    const [nameInput, setNameInput] = useState('')
    const [selectedMember, setSelectedMember] = useState(null)
    const [selectedServiceId, setSelectedServiceId] = useState('')
    const [feedback, setFeedback] = useState(null)
    const [editingMember, setEditingMember] = useState(null)
    const [form, setForm] = useState({})

    const refresh = () => {
        setBuckets(getVisitorsByCheckCount())
        setServices([...getServices()].sort((a, b) => new Date(b.service_date) - new Date(a.service_date)))
    }

    useEffect(() => {
        refresh()
        const interval = setInterval(refresh, 15000)
        return () => clearInterval(interval)
    }, [])

    const showFeedback = (type, message) => {
        setFeedback({ type, message })
        setTimeout(() => setFeedback(null), 4000)
    }

    const handleRegister = () => {
        if (!selectedMember || !selectedServiceId) return
        const result = registerAttendance(selectedMember.id, selectedServiceId, 'manual', user?.id)
        if (result.error) {
            showFeedback('error', result.error)
        } else {
            showFeedback('success', `Asistencia de ${selectedMember.full_name} registrada`)
            setNameInput('')
            setSelectedMember(null)
            refresh()
        }
    }

    const handleKit = (member, delivered) => {
        setWelcomeKit(member.id, delivered, user?.name)
        showFeedback('success', delivered
            ? `${member.full_name}: kit entregado, pasa a "Miembros etapa 1 completa"`
            : `${member.full_name}: kit desmarcado`)
        refresh()
    }

    const openEdit = (member) => {
        setForm(Object.fromEntries(EDIT_FIELDS.map(f => [f, member[f] || ''])))
        setEditingMember(member)
    }

    const handleSaveEdit = (e) => {
        e.preventDefault()
        if (!form.full_name.trim()) return
        const next = { ...form, full_name: form.full_name.trim(), phone: form.phone.trim(), email: form.email.trim().toLowerCase() }
        // Solo se graba lo que cambió.
        const patch = Object.fromEntries(EDIT_FIELDS.filter(f => next[f] !== (editingMember[f] || '')).map(f => [f, next[f]]))
        if (Object.keys(patch).length > 0) {
            patchMember(editingMember.id, patch)
            showFeedback('success', `Datos de ${next.full_name} actualizados`)
            refresh()
        }
        setEditingMember(null)
    }

    const typeOptions = user?.role === 'admin' ? MEMBER_TYPES : BIENVENIDA_MEMBER_TYPES
    const setField = (field) => (e) => setForm(f => ({ ...f, [field]: e.target.value }))

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-[#111111]">Nuevos</h1>
                <p className="text-[#6E6E6E] mt-1">Visitantes agrupados por cuántas veces han asistido, para saber a quién dar seguimiento</p>
            </div>

            {/* Registro manual de asistencia — para cuando no se alcanzó a
                marcar en vivo durante el culto, pero se puede agregar después. */}
            <div className="bg-white rounded-2xl shadow-[0_2px_12px_rgba(38,150,210,0.08)] p-6 space-y-3">
                <h3 className="text-sm font-semibold text-[#111111] flex items-center gap-2">
                    <CalendarPlus className="w-4 h-4 text-[#2696D2]" /> Agregar asistencia manual
                </h3>
                <p className="text-xs text-[#6E6E6E]">Registra la asistencia de un hermano a cualquier servicio pasado, en cualquier momento.</p>
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3">
                    <MemberAutocomplete
                        value={nameInput}
                        onChange={setNameInput}
                        onSelectMember={setSelectedMember}
                        placeholder="Busca un miembro..."
                    />
                    <select value={selectedServiceId} onChange={(e) => setSelectedServiceId(e.target.value)}
                        className="px-4 py-2.5 rounded-xl border-2 border-gray-100 bg-white text-sm focus:outline-none focus:border-[#2696D2] cursor-pointer">
                        <option value="">Elige un servicio...</option>
                        {services.map(s => (
                            <option key={s.id} value={s.id}>{formatServiceOption(s)}</option>
                        ))}
                    </select>
                    <button onClick={handleRegister} disabled={!selectedMember || !selectedServiceId}
                        className="px-5 py-2.5 rounded-xl text-white font-medium text-sm transition-all hover:shadow-lg disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        style={{ background: 'linear-gradient(135deg, #2696D2, #1D74A8)' }}>
                        Registrar
                    </button>
                </div>
                {feedback && (
                    <div className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm ${feedback.type === 'error' ? 'bg-[#FADBD8] text-[#E74C3C]' : 'bg-[#E1F9EC] text-[#13CD68]'}`}>
                        <CheckCircle2 className="w-4 h-4" /> {feedback.message}
                    </div>
                )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4">
                {COLUMNS.map(n => {
                    const meta = COLUMN_META[n]
                    const visitors = buckets[n] || []
                    return (
                        <div key={n} className="bg-white rounded-2xl shadow-[0_2px_12px_rgba(38,150,210,0.08)] overflow-hidden">
                            <div className="px-4 py-3 flex items-center justify-between gap-2" style={{ background: meta.bg }}>
                                <span className="text-sm font-semibold" style={{ color: meta.color }}>{meta.label}</span>
                                <span className="text-xs font-bold px-2 py-0.5 rounded-full text-white" style={{ background: meta.color }}>{visitors.length}</span>
                            </div>
                            <div className="p-3 space-y-2 max-h-[60vh] overflow-y-auto">
                                {visitors.length === 0 ? (
                                    <p className="text-xs text-[#6E6E6E] px-2 py-4 text-center">Nadie en esta etapa</p>
                                ) : (
                                    visitors.map(({ member, lastAttendance, firstDate }) => (
                                        <div key={member.id} className="px-3 py-2.5 rounded-xl bg-gray-50">
                                            <div className="flex items-start justify-between gap-2">
                                                <p className="text-sm font-medium text-[#111111] flex items-center gap-1.5 min-w-0">
                                                    <UserCheck className="w-3.5 h-3.5 flex-shrink-0" style={{ color: meta.color }} />
                                                    {member.full_name}
                                                </p>
                                                <button onClick={() => openEdit(member)} title={`Editar datos de ${member.full_name}`}
                                                    className="p-1.5 -m-1 rounded-lg text-[#2696D2] hover:bg-[#E8F4FC] cursor-pointer flex-shrink-0">
                                                    <Edit2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                            {member.phone && (
                                                <p className="text-xs text-[#6E6E6E] mt-1 flex items-center gap-1.5">
                                                    <Phone className="w-3 h-3" /> {member.phone}
                                                </p>
                                            )}
                                            {firstDate && (
                                                <p className="text-xs text-[#6E6E6E] mt-1 flex items-center gap-1.5">
                                                    <CalendarPlus className="w-3 h-3" /> Llegó: {formatDate(`${firstDate}T12:00:00`)}
                                                </p>
                                            )}
                                            {lastAttendance && (
                                                <p className="text-xs text-[#6E6E6E] mt-1 flex items-center gap-1.5">
                                                    <Clock className="w-3 h-3" /> Última vez: {formatDate(lastAttendance)}
                                                </p>
                                            )}
                                            {n === 'done' && member.welcome_kit_date && (
                                                <p className="text-xs text-[#6E6E6E] mt-1 flex items-center gap-1.5">
                                                    <Gift className="w-3 h-3" /> Kit: {formatDate(member.welcome_kit_date)}{member.welcome_kit_by ? ` · ${member.welcome_kit_by}` : ''}
                                                </p>
                                            )}
                                            <label className="mt-2 pt-2 border-t border-gray-200 flex items-center gap-2 text-xs font-medium text-[#111111] cursor-pointer">
                                                <input type="checkbox" checked={!!member.welcome_kit_delivered}
                                                    onChange={(e) => handleKit(member, e.target.checked)}
                                                    className="w-4 h-4 accent-[#13CD68] cursor-pointer" />
                                                Kit de bienvenida entregado
                                            </label>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )
                })}
            </div>

            <p className="text-xs text-[#6E6E6E]">
                Al llegar a la 4ª asistencia, se envía automáticamente una notificación push a todas las cuentas con rol Bienvenida.
                Al marcar el kit de bienvenida como entregado, la persona pasa a "Miembros etapa 1 completa".
            </p>

            <Modal isOpen={!!editingMember} onClose={() => setEditingMember(null)} title="Editar datos" size="lg">
                {editingMember && (
                    <form onSubmit={handleSaveEdit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="sm:col-span-2 text-sm font-medium text-[#111111] space-y-1.5">
                                <span>Nombre completo *</span>
                                <input type="text" value={form.full_name} onChange={setField('full_name')} className={INPUT_CLASS} />
                            </label>
                            <label className="text-sm font-medium text-[#111111] space-y-1.5">
                                <span>Teléfono</span>
                                <input type="tel" value={form.phone} onChange={setField('phone')} className={INPUT_CLASS} />
                            </label>
                            <label className="text-sm font-medium text-[#111111] space-y-1.5">
                                <span>Correo electrónico</span>
                                <input type="email" value={form.email} onChange={setField('email')} className={INPUT_CLASS} />
                            </label>
                            <label className="text-sm font-medium text-[#111111] space-y-1.5">
                                <span>Fecha de nacimiento</span>
                                <input type="date" value={form.birth_date} onChange={setField('birth_date')} className={INPUT_CLASS} />
                            </label>
                            <label className="text-sm font-medium text-[#111111] space-y-1.5">
                                <span>Género</span>
                                <select value={form.gender} onChange={setField('gender')} className={`${INPUT_CLASS} cursor-pointer`}>
                                    <option value="">Sin indicar</option>
                                    <option value="M">Masculino</option>
                                    <option value="F">Femenino</option>
                                    <option value="Otro">Otro</option>
                                </select>
                            </label>
                            <label className="text-sm font-medium text-[#111111] space-y-1.5">
                                <span>Estado civil</span>
                                <select value={form.civil_status} onChange={setField('civil_status')} className={`${INPUT_CLASS} cursor-pointer`}>
                                    <option value="">Sin indicar</option>
                                    {CIVIL_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                            </label>
                            <label className="text-sm font-medium text-[#111111] space-y-1.5">
                                <span>Tipo de miembro</span>
                                <select value={form.member_type} onChange={setField('member_type')} className={`${INPUT_CLASS} cursor-pointer`}>
                                    {!typeOptions.includes(form.member_type) && <option value={form.member_type}>{form.member_type}</option>}
                                    {typeOptions.map(t => <option key={t} value={t}>{t}</option>)}
                                </select>
                            </label>
                        </div>
                        {form.member_type !== 'Visitante' && !editingMember.welcome_kit_delivered && (
                            <p className="text-xs bg-[#FFF3CD] text-[#111111] rounded-xl px-3 py-2">
                                Si deja de ser Visitante sin tener el kit entregado, ya no aparecerá en este panel.
                            </p>
                        )}
                        <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                            <button type="button" onClick={() => setEditingMember(null)} className="px-5 py-2.5 rounded-xl border-2 border-gray-200 text-[#6E6E6E] font-medium text-sm hover:bg-gray-50 cursor-pointer">Cancelar</button>
                            <button type="submit" disabled={!form.full_name?.trim()}
                                className="px-5 py-2.5 rounded-xl text-white font-medium text-sm hover:shadow-lg disabled:opacity-40 cursor-pointer"
                                style={{ background: 'linear-gradient(135deg, #2696D2, #1D74A8)' }}>
                                Guardar cambios
                            </button>
                        </div>
                    </form>
                )}
            </Modal>
        </div>
    )
}
