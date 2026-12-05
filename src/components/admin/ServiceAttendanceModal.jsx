import { useState, useEffect, useMemo } from 'react'
import Modal from '../ui/Modal.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import {
    getMembers, createMember, getAttendancesByService, registerAttendance, cancelAttendance, findAttendanceByMemberAndService, addProfileNote,
    getNewVisitorsForService, getPrayerRequestsByService, getMemberById,
} from '../../data/mockData.js'
import { Search, Users, CheckCircle2, Circle, User, UserPlus, Sparkles, HandHeart, Heart, RefreshCw } from 'lucide-react'
import MemberAutocomplete from '../shared/MemberAutocomplete.jsx'

// No toda persona que se anota acá viene por primera vez: también puede ser un
// miembro inactivo que volvió.
const VISIT_MEMBER_TYPES = ['Visitante', 'Miembro Inactivo', 'Miembro Activo']
const EMPTY_VISITOR = { full_name: '', phone: '', gender: 'M', notes: '', member_type: 'Visitante' }

// Los visitantes de primera vez de este servicio, más quienes se anotaron en
// este formulario con otro tipo de miembro.
function getRegisteredHere(serviceId) {
    const visitors = getNewVisitorsForService(serviceId)
    const ids = new Set(visitors.map(m => m.id))
    const others = getAttendancesByService(serviceId)
        .map(a => getMemberById(a.member_id))
        .filter(m => m && m.registered_in_service_id === serviceId && !ids.has(m.id))
    return [...visitors, ...others]
}

export default function ServiceAttendanceModal({ isOpen, onClose, service }) {
    const { user } = useAuth()
    const [activeTab, setActiveTab] = useState('miembros')
    const [searchTerm, setSearchTerm] = useState('')
    const [members, setMembers] = useState(() => getMembers().filter(m => m.is_active).sort((a, b) => a.full_name.localeCompare(b.full_name)))
    const [attendances, setAttendances] = useState(() => getAttendancesByService(service.id))
    const [newVisitors, setNewVisitors] = useState(() => getRegisteredHere(service.id))
    const [newVisitorForm, setNewVisitorForm] = useState(EMPTY_VISITOR)
    const [invitedByName, setInvitedByName] = useState('')
    const [invitedById, setInvitedById] = useState(null)
    const [prayerRequests, setPrayerRequests] = useState(() => getPrayerRequestsByService(service.id))

    // Otros controladores pueden estar registrando peticiones/visitantes al
    // mismo tiempo desde otro dispositivo — al abrir estas pestañas se trae
    // lo último sincronizado, y además hay un botón de actualizar manual.
    useEffect(() => {
        if (activeTab === 'nuevos') setNewVisitors(getRegisteredHere(service.id))
        if (activeTab === 'oracion') setPrayerRequests(getPrayerRequestsByService(service.id))
    }, [activeTab, service.id])

    const filteredMembers = members.filter(m =>
        m.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (m.email || '').toLowerCase().includes(searchTerm.toLowerCase())
    )

    const isPresent = (memberId) => attendances.some(a => a.member_id === memberId)

    const handleToggle = (memberId) => {
        const attendance = findAttendanceByMemberAndService(memberId, service.id)
        if (attendance) {
            cancelAttendance(attendance.id, 'Marcado manual')
        } else {
            registerAttendance(memberId, service.id, 'manual')
        }
        // Update local state to reflect changes immediately
        setAttendances(getAttendancesByService(service.id))
    }

    const handleAddVisitor = () => {
        if (!newVisitorForm.full_name.trim()) return
        const newMember = createMember({
            full_name: newVisitorForm.full_name.trim(),
            phone: newVisitorForm.phone.trim(),
            gender: newVisitorForm.gender,
            member_type: newVisitorForm.member_type,
            registered_in_service_id: service.id,
            groups: [],
        })
        registerAttendance(newMember.id, service.id, 'manual')
        if (newVisitorForm.notes.trim()) {
            addProfileNote(newMember.id, user?.name || 'Equipo de Bienvenida', newVisitorForm.notes.trim())
        }
        // Historial de invitados: queda en la ficha de quien invitó, no en la
        // del visitante, para poder llevar la cuenta de a cuántos ha traído.
        if (invitedById) {
            addProfileNote(invitedById, user?.name || 'Equipo de Bienvenida', `Invitó a ${newMember.full_name} ${newMember.member_type === 'Visitante' ? ' como visitante nuevo' : ''}`)
        }

        setMembers(getMembers().filter(m => m.is_active).sort((a, b) => a.full_name.localeCompare(b.full_name)))
        setAttendances(getAttendancesByService(service.id))
        setNewVisitors(getRegisteredHere(service.id))
        setNewVisitorForm(EMPTY_VISITOR)
        setInvitedByName('')
        setInvitedById(null)
    }

    // Antes de crear una ficha nueva: ¿la persona ya está registrada? (típico
    // en un miembro inactivo que vuelve).
    const nameTerm = newVisitorForm.full_name.trim().toLowerCase()
    const existingMatches = nameTerm.length >= 3
        ? getMembers().filter(m => m.full_name.toLowerCase().includes(nameTerm)).slice(0, 4)
        : []

    const handleMarkExisting = (memberId) => {
        registerAttendance(memberId, service.id, 'manual')
        setAttendances(getAttendancesByService(service.id))
        setNewVisitorForm(EMPTY_VISITOR)
    }

    return (
        <Modal isOpen={isOpen} onClose={onClose} title={`Asistencia: ${service.name}`} size="lg">
            <div className="space-y-4">
                {/* Header Stats */}
                <div className="flex items-center justify-between bg-[#E8F4FC] p-4 rounded-xl border border-[#2696D2]/10">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-sm">
                            <Users className="w-5 h-5 text-[#2696D2]" />
                        </div>
                        <div>
                            <p className="text-xs font-bold text-[#6E6E6E] uppercase">Total Presentes</p>
                            <p className="text-xl font-extrabold text-[#111111]">
                                {attendances.length} <span className="text-sm font-normal text-[#6E6E6E]">de {members.length} miembros</span>
                            </p>
                        </div>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex items-center gap-2 border-b border-gray-100 overflow-x-auto">
                    <button onClick={() => setActiveTab('miembros')}
                        className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer flex-shrink-0 whitespace-nowrap ${activeTab === 'miembros' ? 'border-[#2696D2] text-[#111111]' : 'border-transparent text-[#6E6E6E] hover:text-[#111111]'
                            }`}>
                        <Users className="w-4 h-4" /> Miembros
                    </button>
                    <button onClick={() => setActiveTab('nuevos')}
                        className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer flex-shrink-0 whitespace-nowrap ${activeTab === 'nuevos' ? 'border-[#2696D2] text-[#111111]' : 'border-transparent text-[#6E6E6E] hover:text-[#111111]'
                            }`}>
                        <Sparkles className="w-4 h-4" /> Nuevos {newVisitors.length > 0 && `(${newVisitors.length})`}
                    </button>
                    <button onClick={() => setActiveTab('oracion')}
                        className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 cursor-pointer flex-shrink-0 whitespace-nowrap ${activeTab === 'oracion' ? 'border-[#2696D2] text-[#111111]' : 'border-transparent text-[#6E6E6E] hover:text-[#111111]'
                            }`}>
                        <HandHeart className="w-4 h-4" /> Oración y Gratitud {prayerRequests.length > 0 && `(${prayerRequests.length})`}
                    </button>
                </div>

                {activeTab === 'miembros' ? (
                <>
                {/* Search */}
                <div className="relative">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[#6E6E6E]" />
                    <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Buscar hermano por nombre..."
                        className="w-full pl-12 pr-4 py-3 rounded-xl border-2 border-gray-100 bg-gray-50/30 focus:outline-none focus:border-[#2696D2] focus:bg-white transition-all text-sm"
                    />
                </div>

                {/* Members List */}
                <div className="max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                    <div className="divide-y divide-gray-50">
                        {filteredMembers.map(member => {
                            const attended = isPresent(member.id)
                            return (
                                <div 
                                    key={member.id} 
                                    className={`flex items-center justify-between py-3 px-2 transition-all rounded-xl cursor-pointer hover:bg-gray-50 mb-1 ${
                                        attended ? 'bg-[#E1F9EC]/20' : ''
                                    }`}
                                    onClick={() => handleToggle(member.id)}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="relative">
                                            {member.photo_url ? (
                                                <img src={member.photo_url} alt="" className="w-10 h-10 rounded-full object-cover shadow-sm" />
                                            ) : (
                                                <div className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-sm ${
                                                    attended ? 'bg-[#13CD68]' : 'bg-[#2696D2]'
                                                }`}>
                                                    {member.full_name.charAt(0)}
                                                </div>
                                            )}
                                            {attended && (
                                                <div className="absolute -bottom-1 -right-1 bg-white rounded-full p-0.5 shadow-sm border border-[#13CD68]/20">
                                                    <CheckCircle2 className="w-3.5 h-3.5 text-[#13CD68] fill-[#E1F9EC]" />
                                                </div>
                                            )}
                                        </div>
                                        <div>
                                            <p className={`text-sm font-bold transition-colors ${attended ? 'text-[#0FA855]' : 'text-[#111111]'}`}>
                                                {member.full_name}
                                            </p>
                                            <p className="text-xs text-[#6E6E6E]">{member.member_type}</p>
                                        </div>
                                    </div>

                                    <div className="flex items-center">
                                        {attended ? (
                                            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#E1F9EC] text-[#13CD68] font-bold text-[10px] uppercase tracking-wider border border-[#13CD68]/10 animate-scale-in">
                                                Presente
                                            </div>
                                        ) : (
                                            <div className="w-6 h-6 rounded-full border-2 border-gray-200 flex items-center justify-center transition-all group-hover:border-[#2696D2]/30">
                                                <Circle className="w-4 h-4 text-transparent" />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                        {filteredMembers.length === 0 && (
                            <div className="py-12 text-center text-[#6E6E6E]">
                                <Search className="w-10 h-10 mx-auto mb-2 opacity-20" />
                                <p className="text-sm font-medium">No se encontraron miembros</p>
                            </div>
                        )}
                    </div>
                </div>
                </>
                ) : activeTab === 'nuevos' ? (
                <>
                {/* Quick visitor form */}
                <div className="bg-gray-50/50 border-2 border-dashed border-gray-200 rounded-xl p-4 space-y-3">
                    <p className="text-xs font-bold text-[#6E6E6E] uppercase tracking-wider flex items-center gap-2">
                        <UserPlus className="w-4 h-4" /> Registrar Visita
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                        <input
                            type="text"
                            value={newVisitorForm.full_name}
                            onChange={(e) => setNewVisitorForm(f => ({ ...f, full_name: e.target.value }))}
                            placeholder="Nombre completo *"
                            className="flex-1 px-4 py-2.5 rounded-xl border-2 border-gray-100 bg-white focus:outline-none focus:border-[#2696D2] text-sm"
                        />
                        <input
                            type="tel"
                            value={newVisitorForm.phone}
                            onChange={(e) => setNewVisitorForm(f => ({ ...f, phone: e.target.value }))}
                            placeholder="Teléfono (opcional)"
                            className="flex-1 px-4 py-2.5 rounded-xl border-2 border-gray-100 bg-white focus:outline-none focus:border-[#2696D2] text-sm"
                        />
                        <select
                            value={newVisitorForm.gender}
                            onChange={(e) => setNewVisitorForm(f => ({ ...f, gender: e.target.value }))}
                            className="px-4 py-2.5 rounded-xl border-2 border-gray-100 bg-white focus:outline-none focus:border-[#2696D2] text-sm cursor-pointer">
                            <option value="M">M</option>
                            <option value="F">F</option>
                            <option value="Otro">Otro</option>
                        </select>
                    </div>
                    <label className="flex flex-col sm:flex-row sm:items-center gap-2 text-sm font-medium text-[#111111]">
                        Tipo de miembro
                        <select
                            value={newVisitorForm.member_type}
                            onChange={(e) => setNewVisitorForm(f => ({ ...f, member_type: e.target.value }))}
                            className="flex-1 px-4 py-2.5 rounded-xl border-2 border-gray-100 bg-white focus:outline-none focus:border-[#2696D2] text-sm font-normal cursor-pointer">
                            {VISIT_MEMBER_TYPES.map(t => <option key={t} value={t}>{t === 'Visitante' ? 'Visitante (primera vez)' : t}</option>)}
                        </select>
                    </label>
                    {existingMatches.length > 0 && (
                        <div className="rounded-xl bg-[#FFF3CD] p-3 space-y-1.5">
                            <p className="text-xs font-bold text-[#111111]">¿Ya está registrado? Márcalo presente para no duplicar su ficha:</p>
                            {existingMatches.map(m => (
                                <div key={m.id} className="flex items-center justify-between gap-2 bg-white rounded-lg px-3 py-1.5">
                                    <span className="text-sm text-[#111111] truncate">{m.full_name} <span className="text-xs text-[#6E6E6E]">· {m.member_type}</span></span>
                                    {isPresent(m.id) ? (
                                        <span className="text-xs font-bold text-[#13CD68] flex-shrink-0">Presente</span>
                                    ) : (
                                        <button type="button" onClick={() => handleMarkExisting(m.id)}
                                            className="text-xs font-bold text-[#2696D2] hover:underline cursor-pointer flex-shrink-0">Marcar presente</button>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                    <MemberAutocomplete
                        value={invitedByName}
                        onChange={setInvitedByName}
                        onSelectMember={(member) => setInvitedById(member?.id || null)}
                        placeholder="Invitado de... (opcional) — busca al miembro que lo trajo"
                    />
                    {invitedByName.trim() && !invitedById && (
                        <p className="text-xs text-[#E8A838] -mt-1">Elige a la persona de la lista de sugerencias para que quede registrado en su ficha</p>
                    )}
                    <textarea
                        value={newVisitorForm.notes}
                        onChange={(e) => setNewVisitorForm(f => ({ ...f, notes: e.target.value }))}
                        placeholder="Notas (opcional) — observaciones sobre el visitante..."
                        rows={2}
                        className="w-full px-4 py-2.5 rounded-xl border-2 border-gray-100 bg-white focus:outline-none focus:border-[#2696D2] text-sm resize-none"
                    />
                    <button
                        onClick={handleAddVisitor}
                        disabled={!newVisitorForm.full_name.trim()}
                        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-white text-sm font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer hover:shadow-md"
                        style={{ background: 'linear-gradient(135deg, #13CD68, #0FA855)' }}>
                        <CheckCircle2 className="w-4 h-4" /> Registrar y Marcar Presente
                    </button>
                </div>

                {/* Visitantes nuevos de este servicio (registrados por cualquier controlador) */}
                <div className="max-h-[280px] overflow-y-auto pr-2 custom-scrollbar">
                    <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-bold text-[#6E6E6E] uppercase tracking-wider">Nuevos Registrados en Este Servicio</p>
                        <button onClick={() => setNewVisitors(getRegisteredHere(service.id))}
                            className="flex items-center gap-1 text-xs text-[#2696D2] hover:underline cursor-pointer flex-shrink-0" aria-label="Actualizar">
                            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
                        </button>
                    </div>
                    {newVisitors.length === 0 ? (
                        <div className="py-10 text-center text-[#6E6E6E]">
                            <Sparkles className="w-10 h-10 mx-auto mb-2 opacity-20" />
                            <p className="text-sm font-medium">Aún no hay visitantes nuevos registrados en este servicio</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-gray-50">
                            {newVisitors.map(member => (
                                <div key={member.id} className="flex items-center justify-between py-3 px-2">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-sm bg-[#13CD68]">
                                            {member.full_name.charAt(0)}
                                        </div>
                                        <div>
                                            <p className="text-sm font-bold text-[#0FA855]">{member.full_name}</p>
                                            <p className="text-xs text-[#6E6E6E]">{member.phone || 'Sin teléfono'} • {member.member_type}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#E1F9EC] text-[#13CD68] font-bold text-[10px] uppercase tracking-wider border border-[#13CD68]/10">
                                        Presente
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
                </>
                ) : (
                <>
                {/* Peticiones de oración y gratitud de este servicio */}
                <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-[#6E6E6E] uppercase tracking-wider">Registradas en este servicio</p>
                    <button onClick={() => setPrayerRequests(getPrayerRequestsByService(service.id))}
                        className="flex items-center gap-1 text-xs text-[#2696D2] hover:underline cursor-pointer flex-shrink-0" aria-label="Actualizar">
                        <RefreshCw className="w-3.5 h-3.5" /> Actualizar
                    </button>
                </div>
                <div className="max-h-[440px] overflow-y-auto pr-2 custom-scrollbar space-y-2">
                    {prayerRequests.length === 0 ? (
                        <div className="py-10 text-center text-[#6E6E6E]">
                            <HandHeart className="w-10 h-10 mx-auto mb-2 opacity-20" />
                            <p className="text-sm font-medium">Aún no hay peticiones ni agradecimientos en este servicio</p>
                        </div>
                    ) : (
                        prayerRequests.map(request => (
                            <div key={request.id} className="flex items-start gap-3 p-3 rounded-xl bg-gray-50/50 border border-gray-100">
                                {request.type === 'oracion' ? (
                                    <HandHeart className="w-4 h-4 text-[#2696D2] flex-shrink-0 mt-0.5" />
                                ) : (
                                    <Heart className="w-4 h-4 text-[#13CD68] flex-shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-bold text-[#111111]">{request.author_name || 'Anónimo'}</span>
                                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                                            style={{
                                                background: request.type === 'oracion' ? '#E8F4FC' : '#E1F9EC',
                                                color: request.type === 'oracion' ? '#2696D2' : '#13CD68',
                                            }}>
                                            {request.type === 'oracion' ? 'Oración' : 'Gratitud'}
                                        </span>
                                        {request.type === 'oracion' && request.status === 'contestada' && (
                                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-gray-100 text-[#6E6E6E]">
                                                Contestada
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-sm text-[#111111] mt-1">{request.content}</p>
                                </div>
                            </div>
                        ))
                    )}
                </div>
                </>
                )}
            </div>

            <div className="mt-6 pt-4 border-t border-gray-100 flex justify-end">
                <button 
                    onClick={onClose}
                    className="px-6 py-2.5 rounded-xl bg-gray-100 text-[#111111] font-bold text-sm hover:bg-gray-200 transition-all cursor-pointer"
                >
                    Listo
                </button>
            </div>
        </Modal>
    )
}
