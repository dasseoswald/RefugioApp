/**
 * Data layer for Refugio App.
 * Miembros y Usuarios se sincronizan con Cloud Firestore (compartidos entre
 * todos los dispositivos/usuarios). El resto de las "tablas" sigue en
 * memoria + localStorage por ahora, pendiente de migración.
 */
import { db } from '../firebase.js'
import { collection, doc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, onSnapshot, writeBatch, arrayUnion, query, where, orderBy, limit } from 'firebase/firestore'

// Ubicación de la iglesia (por defecto la de Un Refugio para la Familia,
// Coelemu) para el registro automático de asistencia por GPS. El radio
// incluye margen para la imprecisión típica del GPS de un celular (10-50m).
// Son `let` porque applyChurchProfile() los reemplaza por los de la iglesia
// que corresponda a la sesión actual (ver setCurrentChurchId más abajo).
export let CHURCH_LOCATION = { lat: -36.4905608, lng: -72.7041862 }
export let CHECKIN_RADIUS_METERS = 100

// ---- Multi-iglesia: iglesia actual de la sesión ----
// Todas las colecciones "núcleo" (miembros, usuarios, servicios,
// asistencias, hojas de vida/notas) se sincronizan filtradas por esta
// iglesia — ver startCoreDataSync más abajo. Arranca en 'refugio' porque es
// el comportamiento de hoy (login/registro sin parámetro) hasta que
// AuthContext la resuelva de verdad para la sesión que inició.
let CURRENT_CHURCH_ID = 'refugio'
export function getCurrentChurchId() { return CURRENT_CHURCH_ID }
export function setCurrentChurchId(id) { CURRENT_CHURCH_ID = id || 'refugio' }

function churchDocRef(id) { return doc(db, 'churches', id) }

export async function getChurchBySlug(slug) {
    if (!slug) return null
    const snap = await getDocs(query(collection(db, 'churches'), where('slug', '==', slug), limit(1)))
    if (snap.empty) return null
    const d = snap.docs[0]
    return { id: d.id, ...d.data() }
}

export function subscribeChurchProfile(churchId, callback) {
    if (!churchId) { callback(null); return () => {} }
    return onSnapshot(churchDocRef(churchId), (snap) => {
        callback(snap.exists() ? { id: snap.id, ...snap.data() } : null)
    }, (err) => console.error('Error sincronizando el perfil de la iglesia', err))
}

export async function getChurchProfile(churchId) {
    if (!churchId) return null
    const snap = await getDoc(churchDocRef(churchId))
    return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

// Aplica los datos propios de una iglesia (ministerios, ubicación de
// check-in) a las variables globales que el resto de la app ya usa. Se
// llama una vez, al terminar de cargar la sesión, ANTES de que cualquier
// pantalla se renderice — así Refugio no necesita ningún cambio (sus
// valores por defecto ya son los correctos) y una iglesia nueva ve los
// suyos desde la primera pantalla.
export function applyChurchProfile(church) {
    if (!church) return
    if (church.ministries?.length) OPERATIONAL_GROUPS = church.ministries
    if (church.location?.lat != null && church.location?.lng != null) {
        CHURCH_LOCATION = { lat: church.location.lat, lng: church.location.lng }
        if (church.location.radius_m) CHECKIN_RADIUS_METERS = church.location.radius_m
    }
}

// Distancia entre dos coordenadas GPS en metros (fórmula de Haversine).
export function distanceInMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000
    const toRad = (deg) => (deg * Math.PI) / 180
    const dLat = toRad(lat2 - lat1)
    const dLng = toRad(lng2 - lng1)
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
    return 2 * R * Math.asin(Math.sqrt(a))
}

// Cada check acumulado (según cantidad de servicios a los que ha asistido un
// visitante) corresponde a una acción presencial que el equipo de bienvenida
// debe realizar: 1=Bienvenida, 2=Folleto, 3=Charla de 5 min, 4=Kit de bienvenida.
export const WELCOME_CHECK_ACTIONS = ['Bienvenida', 'Folleto', 'Charla de 5 minutos', 'Kit de bienvenida']

// Los ministerios de Refugio son el valor por defecto (arranca la app con
// esto antes de saber a qué iglesia pertenece la sesión, y es lo que usa
// Refugio mismo). Para una iglesia nueva, setOperationalGroupsFromChurch()
// lo reemplaza por los ministerios que definió al crearla — por eso es
// `let` y no `const`.
export let OPERATIONAL_GROUPS = [
    { id: 'escuela-discipulo', name: 'Escuela del Discípulo', field: 'escuela_discipulo', icon: 'BookOpen' },
    { id: 'buena-tierra', name: 'Buena Tierra', field: 'buena_tierra', icon: 'Sprout' },
    { id: 'jovenes', name: 'Jóvenes', field: 'grupo_jovenes', icon: 'Users' },
    { id: 'damas', name: 'Damas', field: 'grupo_damas', icon: 'UserCircle' },
    { id: 'alabanza', name: 'Alabanza / Música', field: 'grupo_alabanza', icon: 'Music' },
    { id: 'refugios', name: 'Pequeños Refugios', field: 'grupo_refugios', icon: 'Home' },
]

let MEMBERS = [
    { id: '1', full_name: 'María García López', birth_date: '1985-03-15', gender: 'F', civil_status: 'Casado', member_type: 'Miembro Activo', phone: '+591 789-1234', email: 'maria@iglesia.com', photo_url: null, is_active: true, created_at: '2024-01-10', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 1 },
    { id: '2', full_name: 'Carlos Mendoza Ruiz', birth_date: '1990-07-22', gender: 'M', civil_status: 'Soltero', member_type: 'Servidor', phone: '+591 789-5678', email: 'carlos@iglesia.com', photo_url: null, is_active: true, created_at: '2024-02-15', groups: ['Buena Tierra'], buena_tierra: true },
    { id: '3', full_name: 'Ana Sofía Torrez', birth_date: '1978-11-30', gender: 'F', civil_status: 'Casado', member_type: 'Líder', phone: '+591 789-9012', email: 'ana@iglesia.com', photo_url: null, is_active: true, created_at: '2023-06-20', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 1 },
    { id: '4', full_name: 'Roberto Flores Vega', birth_date: '1995-01-08', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '+591 789-3456', email: 'roberto@iglesia.com', photo_url: null, is_active: true, created_at: '2024-05-01', groups: ['Buena Tierra'], buena_tierra: true },
    { id: '5', full_name: 'Oswald Dassé', birth_date: '', gender: 'M', civil_status: '', member_type: 'Líder', phone: '', email: 'dasse.oswald@gmail.com', photo_url: null, is_active: true, created_at: '2022-01-01', groups: [] },
    { id: '6', full_name: 'Pedro Sánchez Cruz', birth_date: '2000-04-25', gender: 'M', civil_status: 'Soltero', member_type: 'Visitante', phone: '+591 789-2345', email: 'pedro@iglesia.com', photo_url: null, is_active: true, created_at: '2025-01-15', groups: [] },
    { id: '7', full_name: 'Isabel Moreno Luna', birth_date: '1970-12-03', gender: 'F', civil_status: 'Viudo', member_type: 'Miembro Activo', phone: '+591 789-6789', email: 'isabel@iglesia.com', photo_url: null, is_active: false, created_at: '2023-03-10', groups: ['Buena Tierra'], buena_tierra: true },
    { id: '8', full_name: 'Diego Vargas Paz', birth_date: '1992-06-18', gender: 'M', civil_status: 'Casado', member_type: 'Servidor', phone: '+591 789-0123', email: 'diego@iglesia.com', photo_url: null, is_active: true, created_at: '2024-03-20', groups: ['Buena Tierra'], buena_tierra: true },
    { id: '9', full_name: 'Valentina Quispe', birth_date: '1998-02-14', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '+591 789-4567', email: 'valentina@iglesia.com', photo_url: null, is_active: true, created_at: '2024-08-05', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 1 },
    { id: '10', full_name: 'Fernando Chávez Mejía', birth_date: '1982-08-30', gender: 'M', civil_status: 'Casado', member_type: 'Líder', phone: '+591 789-8901', email: 'fernando@iglesia.com', photo_url: null, is_active: true, created_at: '2023-01-15', groups: ['Buena Tierra'], buena_tierra: true },
    { id: '11', full_name: 'Camila Ortega Solís', birth_date: '2003-05-20', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '+591 789-1122', email: 'camila@iglesia.com', photo_url: null, is_active: true, created_at: '2025-01-20', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 1 },
    { id: '12', full_name: 'Javier Linares Bernal', birth_date: '1975-10-09', gender: 'M', civil_status: 'Casado', member_type: 'Miembro Activo', phone: '+591 789-3344', email: 'javier@iglesia.com', photo_url: null, is_active: true, created_at: '2023-09-12', groups: ['Buena Tierra'], buena_tierra: true },

    // ============ Importados desde "Inscripción de escuela de discipulos.xlsx" ============
    { id: '13', full_name: 'Aliso Danai Carrasco Santana', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '+56932377298', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 1 },
    { id: '14', full_name: 'Javiera Constanza Ortiz Flores', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '929870309', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 1 },
    { id: '15', full_name: 'Amalia Soledad Flores Silva', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '99080550', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '16', full_name: 'Bruno Andrés Romero Villegas', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '933138691', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '17', full_name: 'Camila Andrea Rivas Rosales', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '937688323', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '18', full_name: 'Carlos Alberto Chávez Vega', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '984354884', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '19', full_name: 'Carmen Cecilia Cisternas Roa', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '945619195', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '20', full_name: 'Cristian Alejandro Hernández Contreras', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '937688323', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '21', full_name: 'Elizabeth Aguayo Gatica', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '923896289', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '22', full_name: 'Isidora Ailyn Montes Cisternas', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '9 65315158', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '23', full_name: 'Krishna Daniela Muñoz Mieres', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '932091358', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '24', full_name: 'Valentina Fuentealba Tapia', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '+56946676093', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '25', full_name: 'Natalia Luengo', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '26', full_name: 'Monserrat Garcia', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '27', full_name: 'Christopher Alvear', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '28', full_name: 'Paula Hurtado', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '29', full_name: 'Karin Ortiz', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '30', full_name: 'Victor Ortiz', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '31', full_name: 'Aline Ortiz', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '32', full_name: 'Fernanda Reyes', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '33', full_name: 'Carla Ñamcupan', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '34', full_name: 'Antonia Parra Cisterna', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 2 },
    { id: '35', full_name: 'Catalina Juliet Neira Aguayo', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 3 },
    { id: '36', full_name: 'Jazmin Zeballos', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 3 },
    { id: '37', full_name: 'Juan Campos Saavedra', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 3 },
    { id: '38', full_name: 'Darlyn Pizarro Lopez', birth_date: '', gender: '', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 3 },
    { id: '39', full_name: 'Dayris Aguilera Espinoza', birth_date: '', gender: 'F', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 3 },
    { id: '40', full_name: 'Cristóbal Sebastián Salas Salas', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 3 },
    { id: '41', full_name: 'José Luis Zapata', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 3 },
    { id: '42', full_name: 'Mathews Dassé', birth_date: '', gender: 'M', civil_status: 'Soltero', member_type: 'Miembro Activo', phone: '', email: '', photo_url: null, is_active: true, created_at: '2026-01-15', groups: ['Escuela del Discípulo'], escuela_discipulo: true, escuela_discipulo_level: 3 },
]

function generatePastSundays(count) {
    const sundays = []
    const today = new Date()
    let current = new Date(today)
    current.setDate(current.getDate() - current.getUTCDay()) // Force to Sunday of current week if not already
    for (let i = 0; i < count; i++) {
        sundays.push(new Date(current))
        current.setDate(current.getDate() - 7)
    }
    return sundays
}

const pastSundays = generatePastSundays(14)

let SERVICES = pastSundays.map((date, index) => ({
    id: `svc-${index + 1}`,
    name: index === 0 ? 'Servicio Dominical' : `Servicio Dominical`,
    service_date: date.toISOString().split('T')[0],
    service_type: 'sunday',
    pastor_name: index % 3 === 0 ? 'Pastora Lucía Ramírez' : index % 3 === 1 ? 'Pastor Miguel Ángel' : 'Pastor David Hernández',
    starts_at: '07:00',
    ends_at: '13:00',
    is_active: index === 0,
    created_at: date.toISOString(),
}))

function generateAttendances() {
    const attendances = []
    let idCounter = 1
    const methods = ['manual', 'manual', 'manual', 'facial']
    const activeMembers = MEMBERS.filter(m => m.is_active)

    SERVICES.forEach((service, svcIndex) => {
        const attendeeCount = Math.floor(Math.random() * 4) + (activeMembers.length - 3)
        const shuffled = [...activeMembers].sort(() => Math.random() - 0.5)
        const attendees = shuffled.slice(0, Math.min(attendeeCount, activeMembers.length))

        attendees.forEach((member) => {
            const hour = 7 + Math.floor(Math.random() * 4)
            const minute = Math.floor(Math.random() * 60)
            const checkIn = new Date(service.service_date)
            checkIn.setHours(hour, minute, 0)

            attendances.push({
                id: `att-${idCounter++}`,
                member_id: member.id,
                service_id: service.id,
                check_in_time: checkIn.toISOString(),
                method: methods[Math.floor(Math.random() * methods.length)],
                attendance_type: Math.random() > 0.1 ? 'presencial' : 'online',
                registered_by: null,
                notes: null,
                is_cancelled: false,
            })
        })
    })

    return attendances
}

let ATTENDANCES = generateAttendances()

let USERS = [
    { id: 'user-1', email: 'dasse.oswald@gmail.com', role: 'admin', member_id: '5', name: 'Oswald Dassé', photo_url: null },
    { id: 'user-2', email: 'controller@churchattend.com', role: 'controller', member_id: '3', name: 'Ana Sofía Torrez', photo_url: null },
    { id: 'user-3', email: 'attendee@churchattend.com', role: 'attendee', member_id: '1', name: 'María García', photo_url: null },
]

const SYSTEM_SETTINGS = {
    church_name: 'Iglesia Vida Nueva',
    church_logo: null,
    timezone: 'America/La_Paz',
    service_start_time: '07:00',
    service_end_time: '13:00',
    facial_recognition_enabled: false,
}

export function getMembers() { return [...MEMBERS] }

export function getMemberById(id) { return MEMBERS.find(m => m.id === id) || null }

export function getMemberByEmail(email) {
    if (!email) return null
    return MEMBERS.find(m => m.email && m.email.toLowerCase() === email.toLowerCase()) || null
}

// Nombre "normalizado" para comparar duplicados: minúsculas, sin tildes,
// sin guiones bajos/números/puntuación (típico de un apodo tipo "vale_") y
// sin espacios de más — así "Hans Dassé" y "Hans Dasse" quedan iguales, y
// "vale_ Fuentealba" queda como "vale fuentealba".
// Quita las marcas diacríticas combinantes que deja normalize('NFD') sobre
// una vocal con tilde (rango Unicode 0x0300-0x036F), comparando por CÓDIGO
// numérico en vez de con un literal dentro de un regex — un literal ahí es
// frágil (un editor puede "arreglar" el acento sin querer y romper el rango
// en silencio). Eso fue justo lo que pasó antes: al no reconocerse la marca
// aquí, el siguiente paso de limpieza la trataba como puntuación y la
// reemplazaba por un espacio, partiendo la palabra en dos
// (ej. "hernández" → "herna ndez", que ya no calzaba con "hernandez").
function stripDiacritics(str) {
    let result = ''
    for (const ch of str) {
        const code = ch.codePointAt(0)
        if (code < 0x0300 || code > 0x036f) result += ch
    }
    return result
}

function normalizeNameForDuplicates(name) {
    return stripDiacritics((name || '').toLowerCase().normalize('NFD'))
        .replace(/[^a-z\s]/g, ' ') // quita guiones bajos, números, puntuación
        .replace(/\s+/g, ' ')
        .trim()
}

// ¿"word" es el mismo nombre que "target", o un apodo/abreviación de él?
// Ej: wordMatches('vale', 'valentina') → true (prefijo de al menos 3
// letras); wordMatches('ana', 'anais') → true. No compara al revés (que el
// nombre CORTO esté contenido en el largo, nunca al contrario) para no
// disparar con cualquier coincidencia parcial.
function wordMatches(word, target) {
    if (word === target) return true
    return word.length >= 3 && target.startsWith(word)
}

// Agrupa a los miembros activos que probablemente sean la misma persona:
// nombre normalizado idéntico ("Hans Dassé" / "Hans Dasse"), uno de los dos
// quedó registrado solo con el nombre de pila ("Dayris" vs "Dayris Aguilera
// Espinoza"), o con un apodo/abreviación ("vale_ Fuentealba" vs "Valentina
// Fuentealba Tapia") — para que el administrador los revise y los unifique
// con mergeMembers(). Como siempre hay revisión humana antes de unificar, se
// prefiere mostrar de más a mostrar de menos.
// Fichas que el equipo ya revisó y marcó como personas distintas.
function markedAsDifferent(a, b) {
    return (a.not_duplicate_ids || []).includes(b.id) || (b.not_duplicate_ids || []).includes(a.id)
}

// Botón "Ignorar": deja anotado en cada ficha que las otras del grupo son
// otra persona, para no volver a sugerirlas (en ningún dispositivo).
export function ignoreDuplicateGroup(group) {
    group.forEach(member => {
        const others = group.filter(m => m.id !== member.id).map(m => m.id)
        patchMember(member.id, { not_duplicate_ids: [...new Set([...(member.not_duplicate_ids || []), ...others])] })
    })
}

export function getPossibleDuplicateMembers() {
    const active = MEMBERS.filter(m => m.is_active !== false && (m.full_name || '').trim())
    const used = new Set()
    const groups = []

    const sameName = (wordsShort, wordsLong) => {
        if (wordsShort.length === 0) return false
        // Cada palabra del nombre más corto debe reconocerse en el más
        // largo (exacta o como apodo) — así ambos apellidos/nombres tienen
        // que calzar, no basta con que coincida uno solo por casualidad.
        return wordsShort.every(w => wordsLong.some(t => wordMatches(w, t)))
    }

    for (let i = 0; i < active.length; i++) {
        if (used.has(active[i].id)) continue
        const a = active[i]
        const wordsA = normalizeNameForDuplicates(a.full_name).split(' ').filter(Boolean)
        const matches = [a]

        for (let j = i + 1; j < active.length; j++) {
            if (used.has(active[j].id)) continue
            const b = active[j]
            const wordsB = normalizeNameForDuplicates(b.full_name).split(' ').filter(Boolean)
            const [shorter, longer] = wordsA.length <= wordsB.length ? [wordsA, wordsB] : [wordsB, wordsA]
            if (sameName(shorter, longer) && !matches.some(m => markedAsDifferent(m, b))) matches.push(b)
        }

        if (matches.length > 1) {
            matches.forEach(m => used.add(m.id))
            groups.push(matches)
        }
    }

    return groups
}

function memberDocRef(id) { return doc(db, 'members', id) }

// Aplica un cambio parcial a un miembro: actualiza la caché local al instante
// (misma UX de siempre) y además lo graba en Firestore para que sea visible
// para todos los demás usuarios/dispositivos.
export function patchMember(id, patch) {
    const index = MEMBERS.findIndex(m => m.id === id)
    if (index === -1) return null
    const updated = { ...MEMBERS[index], ...patch }
    MEMBERS = MEMBERS.map((m, i) => (i === index ? updated : m))
    updateDoc(memberDocRef(id), patch).catch(err => console.error('No se pudo sincronizar el miembro', err))
    return updated
}

export function createMember(data) {
    const id = `mem-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const newMember = { ...data, id, email: (data.email || '').trim().toLowerCase(), created_at: new Date().toISOString(), is_active: true, church_id: data.church_id || CURRENT_CHURCH_ID }

    // Auto-asignación a múltiples ministerios
    if (data.groups && Array.isArray(data.groups)) {
        data.groups.forEach(groupName => {
            const opGroup = OPERATIONAL_GROUPS.find(g => g.name === groupName)
            if (opGroup) {
                newMember[opGroup.field] = true
                if (opGroup.field === 'escuela_discipulo') newMember.escuela_discipulo_level = 1
            }
        })
    }

    MEMBERS = [...MEMBERS, newMember]
    const { id: _id, ...rest } = newMember
    setDoc(memberDocRef(id), rest).catch(err => console.error('No se pudo guardar el miembro', err))
    return newMember
}

export function updateMember(id, data) {
    const index = MEMBERS.findIndex(m => m.id === id)
    if (index === -1) return null

    const normalizedData = data.email != null ? { ...data, email: data.email.trim().toLowerCase() } : data
    const updatedMember = { ...MEMBERS[index], ...normalizedData }

    // Resetear todas las banderas de grupos operativos
    OPERATIONAL_GROUPS.forEach(g => {
        updatedMember[g.field] = false
    })

    // Auto-asignación a múltiples ministerios
    if (data.groups && Array.isArray(data.groups)) {
        data.groups.forEach(groupName => {
            const opGroup = OPERATIONAL_GROUPS.find(g => g.name === groupName)
            if (opGroup) {
                updatedMember[opGroup.field] = true
                if (opGroup.field === 'escuela_discipulo' && !updatedMember.escuela_discipulo_level) {
                    updatedMember.escuela_discipulo_level = 1
                }
            }
        })
    }

    MEMBERS = MEMBERS.map((m, i) => (i === index ? updatedMember : m))
    const { id: _id, ...rest } = updatedMember
    updateDoc(memberDocRef(id), rest).catch(err => console.error('No se pudo sincronizar el miembro', err))
    return updatedMember
}

export function toggleMemberActive(id) {
    const member = MEMBERS.find(m => m.id === id)
    if (!member) return null
    return patchMember(id, { is_active: !member.is_active })
}

// Borrado permanente de un miembro (solo administradores). Limpia también
// lo que quedaría huérfano: sus asistencias y hoja de vida en Firestore, sus
// inscripciones/asistencias de Escuela del Discípulo y Refugios (aún locales),
// sus notas de perfil, y desvincula (sin borrar) cualquier cuenta de usuario
// que apuntara a este miembro para que no quede rota.
export function deleteMember(id) {
    const index = MEMBERS.findIndex(m => m.id === id)
    if (index === -1) return false
    MEMBERS = MEMBERS.filter(m => m.id !== id)
    deleteDoc(memberDocRef(id)).catch(err => console.error('No se pudo eliminar el miembro', err))

    const attendancesToRemove = ATTENDANCES.filter(a => a.member_id === id)
    ATTENDANCES = ATTENDANCES.filter(a => a.member_id !== id)
    attendancesToRemove.forEach(a => deleteDoc(attendanceDocRef(a.id)).catch(err => console.error('No se pudo eliminar una asistencia', err)))

    if (MEMBER_PROFILES[id]) {
        delete MEMBER_PROFILES[id]
        deleteDoc(doc(db, 'memberProfiles', id)).catch(err => console.error('No se pudo eliminar la hoja de vida', err))
    }

    for (let i = ESCUELA_ENROLLMENTS.length - 1; i >= 0; i--) {
        if (ESCUELA_ENROLLMENTS[i].member_id === id) ESCUELA_ENROLLMENTS.splice(i, 1)
    }
    for (let i = ESCUELA_ATTENDANCES.length - 1; i >= 0; i--) {
        if (ESCUELA_ATTENDANCES[i].member_id === id) ESCUELA_ATTENDANCES.splice(i, 1)
    }
    REFUGIO_ENROLLMENTS.filter(e => e.member_id === id).forEach(e => {
        deleteDoc(doc(db, 'refugioEnrollments', e.member_id)).catch(err => console.error('No se pudo borrar la inscripción de refugio', err))
    })
    REFUGIO_ENROLLMENTS = REFUGIO_ENROLLMENTS.filter(e => e.member_id !== id)
    for (let i = PROFILE_NOTES.length - 1; i >= 0; i--) {
        if (PROFILE_NOTES[i].member_id === id) {
            const [removed] = PROFILE_NOTES.splice(i, 1)
            deleteDoc(doc(db, 'profileNotes', removed.id)).catch(err => console.error('No se pudo borrar la nota', err))
        }
    }

    const linkedUsers = USERS.filter(u => u.member_id === id)
    USERS = USERS.map(u => (u.member_id === id ? { ...u, member_id: null } : u))
    linkedUsers.forEach(u => updateDoc(userDocRef(u.id), { member_id: null }).catch(err => console.error('No se pudo desvincular el usuario', err)))

    return true
}

// Junta dos fichas duplicadas de la misma persona en una sola. "keepId" es
// la que sobrevive; "mergeId" es la que desaparece. Todo lo que apuntaba al
// duplicado (asistencias, cuenta de usuario, notas de perfil, inscripciones
// a Escuela/Refugios) se traspasa a la ficha que se conserva en vez de
// perderse, y los campos vacíos de la ficha que se conserva se completan con
// los del duplicado. Si ambas fichas ya tienen asistencia al mismo servicio,
// se descarta la del duplicado (no se puede estar dos veces en lo mismo).
export function mergeMembers(keepId, mergeId) {
    const keep = getMemberById(keepId)
    const merge = getMemberById(mergeId)
    if (!keep || !merge || keepId === mergeId) return { error: 'No se pudo identificar a los dos miembros' }

    // 1. Asistencias: se traspasan, salvo choque con un servicio ya asistido.
    const keepServiceIds = new Set(getAttendancesByMember(keepId).map(a => a.service_id))
    getAttendancesByMember(mergeId).forEach(a => {
        if (keepServiceIds.has(a.service_id)) {
            cancelAttendance(a.id)
        } else {
            ATTENDANCES = ATTENDANCES.map(x => (x.id === a.id ? { ...x, member_id: keepId } : x))
            updateDoc(attendanceDocRef(a.id), { member_id: keepId }).catch(err => console.error('No se pudo traspasar una asistencia', err))
        }
    })

    // 2. Cuenta de usuario vinculada: solo se traspasa si la que se conserva
    // no tiene ya una propia (no se puede tener dos cuentas apuntando igual).
    const keepHasUser = USERS.some(u => u.member_id === keepId)
    if (!keepHasUser) {
        const linkedUser = USERS.find(u => u.member_id === mergeId)
        if (linkedUser) {
            USERS = USERS.map(u => (u.id === linkedUser.id ? { ...u, member_id: keepId } : u))
            updateDoc(userDocRef(linkedUser.id), { member_id: keepId }).catch(err => console.error('No se pudo traspasar la cuenta de usuario', err))
        }
    }

    // 3. Notas de perfil: se traspasan todas a la ficha que se conserva.
    PROFILE_NOTES.forEach((note, i) => {
        if (note.member_id === mergeId) {
            PROFILE_NOTES[i] = { ...note, member_id: keepId }
            updateDoc(doc(db, 'profileNotes', note.id), { member_id: keepId }).catch(err => console.error('No se pudo traspasar una nota', err))
        }
    })

    // 4. Escuela del Discípulo y Refugios: solo se traspasa la inscripción si
    // la ficha que se conserva no tenía ya una propia.
    if (!ESCUELA_ENROLLMENTS.some(e => e.member_id === keepId)) {
        const enrollment = ESCUELA_ENROLLMENTS.find(e => e.member_id === mergeId)
        if (enrollment) enrollment.member_id = keepId
    }
    ESCUELA_ATTENDANCES.forEach(a => { if (a.member_id === mergeId) a.member_id = keepId })
    if (!REFUGIO_ENROLLMENTS.some(e => e.member_id === keepId)) {
        const enrollment = REFUGIO_ENROLLMENTS.find(e => e.member_id === mergeId)
        if (enrollment) {
            REFUGIO_ENROLLMENTS = REFUGIO_ENROLLMENTS.map(e => (e.member_id === mergeId ? { ...e, member_id: keepId } : e))
            setDoc(doc(db, 'refugioEnrollments', keepId), { refugio_id: enrollment.refugio_id }).catch(err => console.error('No se pudo traspasar la inscripción de refugio', err))
            deleteDoc(doc(db, 'refugioEnrollments', mergeId)).catch(err => console.error('No se pudo borrar la inscripción antigua de refugio', err))
        }
    }

    // 5. Completa los campos vacíos de la ficha que se conserva con los del
    // duplicado, y une (OR) las banderas de ministerio de ambos.
    const patch = {}
    ;['email', 'phone', 'birth_date', 'gender', 'civil_status', 'photo_url', 'buena_tierra_class',
        'welcome_kit_delivered', 'welcome_kit_date', 'welcome_kit_by', 'connected_cet', 'cet_connected_date'].forEach(field => {
        if (!keep[field] && merge[field]) patch[field] = merge[field]
    })
    OPERATIONAL_GROUPS.forEach(g => {
        if (merge[g.field] && !keep[g.field]) patch[g.field] = true
    })
    const groups = [...new Set([...(keep.groups || []), ...(merge.groups || [])])]
    if (groups.length > (keep.groups || []).length) patch.groups = groups
    if (Object.keys(patch).length > 0) patchMember(keepId, patch)

    // 6. Borra la ficha duplicada (ya no le queda nada apuntando a ella).
    MEMBERS = MEMBERS.filter(m => m.id !== mergeId)
    deleteDoc(memberDocRef(mergeId)).catch(err => console.error('No se pudo eliminar el duplicado', err))
    if (MEMBER_PROFILES[mergeId]) {
        delete MEMBER_PROFILES[mergeId]
        deleteDoc(doc(db, 'memberProfiles', mergeId)).catch(() => {})
    }

    return { data: getMemberById(keepId) }
}

export function getServices() { return [...SERVICES] }

function localDateStr(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

// Próximas "ocasiones" de jueves y domingo, calculadas directamente por
// fecha — NO dependen de que exista un registro creado en el módulo
// Servicios. Cada ocasión usa un id determinístico ("2026-08-06_thursday")
// para que el calendario/repertorio de un ministerio (ej. Alabanza) sea un
// sistema aparte, independiente de si alguien creó el servicio formal o no.
export function getUpcomingAlabanzaOccasions(count = 8) {
    const occasions = []
    const current = new Date()
    current.setHours(0, 0, 0, 0)
    while (occasions.length < count) {
        const day = current.getDay() // 0=domingo, 4=jueves
        if (day === 0 || day === 4) {
            const dateStr = localDateStr(current)
            const type = day === 0 ? 'sunday' : 'thursday'
            occasions.push({ id: `${dateStr}_${type}`, service_date: dateStr, service_type: type })
        }
        current.setDate(current.getDate() + 1)
    }
    return occasions
}

// Cada tipo de servicio (domingo, jueves) tiene su propio servicio "activo",
// independiente del otro. Si no se pide un tipo puntual, se adivina según el
// día de hoy (domingo=0, jueves=4); fuera de esos días, cae al comportamiento
// anterior (cualquier servicio activo).
//
// Un service_type ausente se trata como 'sunday' (igual que en
// ServicesPage.jsx) — servicios creados antes de que existiera ese campo no
// lo tienen guardado. Sin este default, un domingo "sin tipo" nunca matchea
// expectedType==='sunday', cae al fallback de "cualquier servicio activo" y
// puede devolver por error un jueves activo en su lugar (jueves y domingo
// pueden estar activos al mismo tiempo, así que ese fallback es ambiguo).
export function getActiveService(type) {
    if (type) return SERVICES.find(s => s.is_active && (s.service_type || 'sunday') === type) || null
    const day = new Date().getDay()
    const expectedType = day === 0 ? 'sunday' : day === 4 ? 'thursday' : null
    if (expectedType) {
        const match = SERVICES.find(s => s.is_active && (s.service_type || 'sunday') === expectedType)
        if (match) return match
    }
    return SERVICES.find(s => s.is_active) || SERVICES[0]
}

function serviceDocRef(id) { return doc(db, 'services', id) }
function attendanceDocRef(id) { return doc(db, 'attendances', id) }

export function createService(data) {
    const id = `svc-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const newService = { service_type: 'sunday', ...data, id, is_active: false, created_at: new Date().toISOString(), church_id: CURRENT_CHURCH_ID }
    SERVICES = [...SERVICES, newService]
    const { id: _id, ...rest } = newService
    setDoc(serviceDocRef(id), rest).catch(err => console.error('No se pudo guardar el servicio', err))
    return newService
}

export function updateService(id, data) {
    const index = SERVICES.findIndex(s => s.id === id)
    if (index === -1) return null
    const updated = { ...SERVICES[index], ...data }
    SERVICES = SERVICES.map((s, i) => (i === index ? updated : s))
    updateDoc(serviceDocRef(id), data).catch(err => console.error('No se pudo sincronizar el servicio', err))
    return updated
}

// Activar un servicio solo desactiva otros de su MISMO tipo — un domingo
// activo y un jueves activo pueden coexistir sin pisarse.
export function toggleServiceActive(id) {
    const target = SERVICES.find(s => s.id === id)
    if (!target) return null
    const nextActive = !target.is_active
    const targetType = target.service_type || 'sunday'
    const batch = writeBatch(db)
    SERVICES = SERVICES.map(s => {
        // Un service_type ausente se trata como 'sunday' (igual que en
        // getActiveService) — si no, dos servicios del mismo tipo donde uno
        // no tiene el campo guardado no se reconocen como del mismo tipo, y
        // ambos pueden quedar activos a la vez sin que este toggle los
        // desactive correctamente entre sí.
        if ((s.service_type || 'sunday') !== targetType) return s
        const isActive = (s.id === id) ? nextActive : false
        if (isActive === s.is_active) return s
        batch.update(serviceDocRef(s.id), { is_active: isActive })
        return { ...s, is_active: isActive }
    })
    batch.commit().catch(err => console.error('No se pudo sincronizar la activación del servicio', err))
    return SERVICES.find(s => s.id === id)
}

// Borra un servicio y sus asistencias asociadas (sin ellas, quedarían
// asistencias "huérfanas" apuntando a un service_id que ya no existe).
// No borra peticiones de oración/gratitud ni datos de Alabanza ligados a
// ese servicio — quedan con su service_id, mostrados como corresponda en
// el resto de la app (ej. filtro "Todas las canciones" en Repertorio).
export function deleteService(id) {
    const target = SERVICES.find(s => s.id === id)
    if (!target) return false

    SERVICES = SERVICES.filter(s => s.id !== id)
    deleteDoc(serviceDocRef(id)).catch(err => console.error('No se pudo borrar el servicio', err))

    const attendancesToRemove = ATTENDANCES.filter(a => a.service_id === id)
    ATTENDANCES = ATTENDANCES.filter(a => a.service_id !== id)
    attendancesToRemove.forEach(a => {
        deleteDoc(attendanceDocRef(a.id)).catch(err => console.error('No se pudo borrar una asistencia', err))
    })

    return true
}

export function getAttendances() { return [...ATTENDANCES] }

export function getAttendancesByService(serviceId) {
    return ATTENDANCES.filter(a => a.service_id === serviceId && !a.is_cancelled)
}

export function getAttendancesByMember(memberId) {
    return ATTENDANCES.filter(a => a.member_id === memberId && !a.is_cancelled)
}

// Fecha del primer servicio al que asistió. Se usa la fecha del servicio y no
// la hora del registro, porque una asistencia se puede anotar después.
export function getFirstAttendance(memberId) {
    let first = null
    getAttendancesByMember(memberId).forEach(a => {
        const date = SERVICES.find(s => s.id === a.service_id)?.service_date
        if (date && (!first || date < first.date)) first = { serviceId: a.service_id, date }
    })
    return first
}

export function registerAttendance(memberId, serviceId, method = 'manual', registeredBy = null) {
    const existing = ATTENDANCES.find(a => a.member_id === memberId && a.service_id === serviceId && !a.is_cancelled)
    if (existing) return { error: 'Ya registrado en este servicio' }

    const cancelledIndex = ATTENDANCES.findIndex(a => a.member_id === memberId && a.service_id === serviceId && a.is_cancelled)
    if (cancelledIndex !== -1) {
        const reactivated = { ...ATTENDANCES[cancelledIndex], is_cancelled: false, notes: null, check_in_time: new Date().toISOString() }
        ATTENDANCES = ATTENDANCES.map((a, i) => (i === cancelledIndex ? reactivated : a))
        updateDoc(attendanceDocRef(reactivated.id), { is_cancelled: false, notes: null, check_in_time: reactivated.check_in_time })
            .catch(err => console.error('No se pudo sincronizar la asistencia', err))
        return { data: reactivated }
    }

    const id = `att-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const attendance = {
        id,
        member_id: memberId,
        service_id: serviceId,
        check_in_time: new Date().toISOString(),
        method,
        attendance_type: 'presencial',
        registered_by: registeredBy,
        notes: null,
        is_cancelled: false,
        church_id: CURRENT_CHURCH_ID,
    }
    ATTENDANCES = [...ATTENDANCES, attendance]
    const { id: _id, ...rest } = attendance
    setDoc(attendanceDocRef(id), rest).catch(err => console.error('No se pudo guardar la asistencia', err))
    return { data: attendance }
}

export function cancelAttendance(id, reason) {
    const idx = ATTENDANCES.findIndex(a => a.id === id)
    if (idx === -1) return false
    ATTENDANCES = ATTENDANCES.filter(a => a.id !== id)
    deleteDoc(attendanceDocRef(id)).catch(err => console.error('No se pudo eliminar la asistencia', err))
    return true
}

// Visitantes que esta semana (últimos 7 días) alcanzaron un nuevo check de
// bienvenida (su asistencia N-ésima, donde N es su conteo actual de checks),
// para que el Controlador sepa a quién le corresponde qué acción presencial.
export function getVisitorsDueWelcomeThisWeek() {
    const now = Date.now()
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
    return MEMBERS
        .filter(m => m.member_type === 'Visitante' && !m.welcome_kit_delivered)
        .map(member => {
            const attendances = getAttendancesByMember(member.id)
                .slice()
                .sort((a, b) => new Date(a.check_in_time) - new Date(b.check_in_time))
            const checks = Math.min(attendances.length, WELCOME_CHECK_ACTIONS.length)
            if (checks === 0) return null
            const achievedAt = attendances[checks - 1].check_in_time
            if (now - new Date(achievedAt).getTime() > sevenDaysMs) return null
            return { member, checks, action: WELCOME_CHECK_ACTIONS[checks - 1], achievedAt }
        })
        .filter(Boolean)
        .sort((a, b) => new Date(b.achievedAt) - new Date(a.achievedAt))
}

// Igual que getVisitorsDueWelcomeThisWeek pero sin filtrar por "esta
// semana": agrupa a TODOS los visitantes vigentes por cuántos checks de
// bienvenida llevan (1 a 4), con su última asistencia — para el panel del
// rol Bienvenida ("Nuevos"). Cuenta asistencias de cualquier servicio
// (Buena Tierra, domingo, jueves), así que cubre niños y adultos por igual.
// A quien ya se le entregó el kit de bienvenida sale de esas columnas y queda
// en `done` ("Miembros etapa 1 completa"), cualquiera sea su tipo de miembro.
export function getVisitorsByCheckCount() {
    const buckets = { 1: [], 2: [], 3: [], 4: [], done: [] }
    MEMBERS
        .filter(m => m.welcome_kit_delivered)
        .forEach(member => {
            const lastAttendance = getAttendancesByMember(member.id)
                .map(a => a.check_in_time)
                .sort((a, b) => new Date(b) - new Date(a))[0] || null
            buckets.done.push({ member, lastAttendance })
        })
    buckets.done.sort((a, b) => new Date(b.member.welcome_kit_date || 0) - new Date(a.member.welcome_kit_date || 0))
    MEMBERS
        .filter(m => m.member_type === 'Visitante' && !m.welcome_kit_delivered)
        .forEach(member => {
            const attendances = getAttendancesByMember(member.id)
                .slice()
                .sort((a, b) => new Date(a.check_in_time) - new Date(b.check_in_time))
            if (attendances.length === 0) return
            const checks = Math.min(attendances.length, WELCOME_CHECK_ACTIONS.length)
            const lastAttendance = attendances[attendances.length - 1].check_in_time
            buckets[checks].push({ member, checks, lastAttendance, firstDate: getFirstAttendance(member.id)?.date || '' })
        })
    // Arriba los que llegaron más recientemente por primera vez.
    ;[1, 2, 3, 4].forEach(n => buckets[n].sort((a, b) =>
        b.firstDate.localeCompare(a.firstDate) || String(b.member.created_at || '').localeCompare(String(a.member.created_at || ''))))
    return buckets
}

// Marca (o desmarca) la entrega del kit de bienvenida.
export function setWelcomeKit(memberId, delivered, byName) {
    return patchMember(memberId, {
        welcome_kit_delivered: !!delivered,
        welcome_kit_date: delivered ? new Date().toISOString() : null,
        welcome_kit_by: delivered ? (byName || null) : null,
    })
}

// Miembros (no visitantes) que llevan 2, 3 o 4+ cultos regulares (domingo o
// jueves) SEGUIDOS sin asistir — para que el equipo pueda ir a buscar a
// quien se está alejando, antes de que se pierda del todo. Solo se cuentan
// los cultos desde la primera vez que la persona asistió alguna vez (así no
// se le cuentan en contra cultos de antes de que existiera como miembro
// activo); quien nunca ha asistido no aparece acá — ese es un caso distinto
// (ver getVisitorsByCheckCount).
export function getMembersWithConsecutiveAbsences() {
    // Un culto es una FECHA en la que se registró asistencia: los servicios
    // repetidos el mismo día cuentan una vez, y los creados sin asistencia
    // (programados o por error) no cuentan como falta de nadie.
    const idsByDate = new Map()
    getServices()
        .filter(s => (s.service_type || 'sunday') !== 'buena-tierra')
        .forEach(s => idsByDate.set(s.service_date, [...(idsByDate.get(s.service_date) || []), s.id]))
    const heldDates = [...idsByDate]
        .filter(([, ids]) => ids.some(id => getAttendancesByService(id).length > 0))
        .sort(([a], [b]) => b.localeCompare(a)) // más reciente primero

    const buckets = { 2: [], 3: [], 4: [] }

    MEMBERS
        .filter(m => m.is_active !== false && m.member_type !== 'Visitante')
        .forEach(member => {
            const attendedServiceIds = new Set(getAttendancesByMember(member.id).map(a => a.service_id))
            // Cultos sin asistir desde la última vez que vino.
            const streak = heldDates.findIndex(([, ids]) => ids.some(id => attendedServiceIds.has(id)))
            if (streak === -1) return // nunca ha asistido, no corresponde a este reporte

            if (streak >= 2) {
                const bucket = Math.min(streak, 4)
                buckets[bucket].push({ member, streak, lastAttendedDate: heldDates[streak][0] })
            }
        })

    Object.values(buckets).forEach(list => list.sort((a, b) => b.streak - a.streak))
    return buckets
}

// ---- Notificaciones internas (campanita en la barra superior) ----
// Se crean SOLO desde Cloud Functions (checkConsecutiveAbsences y
// onGroupNoticeCreated, ver functions/index.js) — el cliente nunca escribe
// un aviso nuevo, solo se suscribe a los que le corresponden y marca como
// leídos los propios agregando su uid a read_by (así cada persona tiene su
// propio estado de lectura sobre el mismo documento).
//
// Un aviso llega por DOS caminos posibles, según cómo se haya emitido:
// - target_roles: para avisos por rol (inasistencias seguidas, "enviar a
//   todos" desde Mensajes).
// - target_member_ids: para avisos de un ministerio específico (Mensajes
//   por grupo), que no corresponden a un rol sino a quién está marcado en
//   ese campo del ministerio, sin importar su rol de cuenta.
// Se combinan ambas suscripciones porque Firestore no permite un OR entre
// dos array-contains distintos en una sola consulta.
export function subscribeNotifications(role, memberId, callback) {
    if (!role) { callback([]); return () => {} }
    let byRole = []
    let byMember = []
    const emit = () => {
        const merged = new Map()
        byRole.forEach(n => merged.set(n.id, n))
        byMember.forEach(n => merged.set(n.id, n))
        callback(Array.from(merged.values()).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 50))
    }

    // church_id en la propia consulta: la regla de seguridad exige que el
    // documento coincida con la iglesia de quien pregunta (ver
    // esDestinatarioDeNotificacion en firestore.rules) — sin filtrarlo aquí
    // también, Firestore rechaza la consulta entera por no poder verificar
    // esa condición sobre una lista/query.
    const cid = getCurrentChurchId()
    const unsubRole = onSnapshot(
        query(collection(db, 'notifications'), where('church_id', '==', cid), where('target_roles', 'array-contains', role), orderBy('created_at', 'desc'), limit(50)),
        (snap) => { byRole = snap.docs.map(d => ({ id: d.id, ...d.data() })); emit() },
        (err) => console.error('Error sincronizando notificaciones (rol)', err)
    )
    let unsubMember = () => {}
    if (memberId) {
        unsubMember = onSnapshot(
            query(collection(db, 'notifications'), where('church_id', '==', cid), where('target_member_ids', 'array-contains', memberId), orderBy('created_at', 'desc'), limit(50)),
            (snap) => { byMember = snap.docs.map(d => ({ id: d.id, ...d.data() })); emit() },
            (err) => console.error('Error sincronizando notificaciones (miembro)', err)
        )
    }
    return () => { unsubRole(); unsubMember() }
}

export function markNotificationRead(notificationId, uid) {
    if (!uid) return
    return updateDoc(doc(db, 'notifications', notificationId), { read_by: arrayUnion(uid) })
        .catch(err => console.error('No se pudo marcar la notificación como leída', err))
}

export function markAllNotificationsRead(notificationIds, uid) {
    if (!uid || notificationIds.length === 0) return
    return Promise.all(notificationIds.map(id => markNotificationRead(id, uid)))
}

// ---- Chat privado 1 a 1 entre miembros ----
// Id determinístico (los dos uid de Firebase Auth, ordenados y unidos) para
// que dos personas nunca terminen con dos conversaciones distintas entre
// sí sin importar quién le escribió primero a quién.
export function conversationIdFor(uidA, uidB) {
    return [uidA, uidB].sort().join('_')
}

export function subscribeConversations(uid, callback) {
    if (!uid) { callback([]); return () => {} }
    const q = query(collection(db, 'conversations'), where('participants', 'array-contains', uid), orderBy('last_message_at', 'desc'))
    return onSnapshot(q, (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    }, (err) => console.error('Error sincronizando conversaciones', err))
}

// Crea la conversación solo si todavía no existe (idempotente gracias al id
// determinístico) — así "escribirle" a alguien con quien ya hay historial
// simplemente reabre el mismo hilo.
export async function getOrCreateConversation(me, other) {
    const conversationId = conversationIdFor(me.uid, other.uid)
    const ref = doc(db, 'conversations', conversationId)
    const snap = await getDoc(ref)
    if (!snap.exists()) {
        const now = new Date().toISOString()
        await setDoc(ref, {
            participants: [me.uid, other.uid].sort(),
            participant_info: {
                [me.uid]: { name: me.name, photo_url: me.photo_url || null },
                [other.uid]: { name: other.name, photo_url: other.photo_url || null },
            },
            last_message: '',
            last_message_at: now,
            last_sender_uid: null,
            last_read_at: { [me.uid]: now },
            created_at: now,
        })
    }
    return conversationId
}

export function listenToConversationMessages(conversationId, callback) {
    const q = query(collection(db, 'conversations', conversationId, 'messages'), orderBy('created_at', 'asc'), limit(300))
    return onSnapshot(q, (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    }, (err) => console.error('Error sincronizando mensajes de la conversación', err))
}

export function sendConversationMessage(conversationId, { content, sender_id, sender_name, sender_photo, sender_uid, media_url, media_type }) {
    const now = new Date().toISOString()
    const messagesRef = collection(db, 'conversations', conversationId, 'messages')
    return Promise.all([
        setDoc(doc(messagesRef), {
            content: content || '',
            sender_id,
            sender_name,
            sender_photo: sender_photo || null,
            sender_uid: sender_uid || null,
            media_url: media_url || null,
            media_type: media_type || null,
            created_at: now,
        }),
        updateDoc(doc(db, 'conversations', conversationId), {
            last_message: (content && content.trim()) || (media_url ? 'Archivo adjunto' : ''),
            last_message_at: now,
            last_sender_uid: sender_uid || null,
            [`last_read_at.${sender_uid}`]: now,
        }),
    ]).catch(err => console.error('No se pudo enviar el mensaje', err))
}

export function deleteConversationMessage(conversationId, messageId) {
    return deleteDoc(doc(db, 'conversations', conversationId, 'messages', messageId))
        .catch(err => console.error('No se pudo borrar el mensaje', err))
}

export function markConversationRead(conversationId, uid) {
    if (!uid) return
    return updateDoc(doc(db, 'conversations', conversationId), { [`last_read_at.${uid}`]: new Date().toISOString() })
        .catch(err => console.error('No se pudo marcar la conversación como leída', err))
}

// ---- Buena Tierra: clases por edad, líder y maestros/ayudantes ----
// Las 3 clases (paz/alegria/faith) son documentos fijos, sembrados una sola
// vez — ver seedBuenaTierraClasses más abajo. El rango de edad lo puede
// editar el propio maestro; asignar maestros/ayudantes queda para el admin
// o quien esté marcado como líder en buenaTierraSettings/main (ver
// firestore.rules: isBuenaTierraLeader/isBuenaTierraTeacherOf).
export function subscribeBuenaTierraClasses(callback) {
    return onSnapshot(collection(db, 'buenaTierraClasses'), (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    }, (err) => console.error('Error sincronizando las clases de Buena Tierra', err))
}

export function updateBuenaTierraClass(classId, data) {
    return setDoc(doc(db, 'buenaTierraClasses', classId), data, { merge: true })
        .catch(err => console.error('No se pudo actualizar la clase de Buena Tierra', err))
}

export function subscribeBuenaTierraSettings(callback) {
    return onSnapshot(doc(db, 'buenaTierraSettings', 'main'), (snap) => {
        callback(snap.exists() ? snap.data() : { leader_member_id: null })
    }, (err) => console.error('Error sincronizando el líder de Buena Tierra', err))
}

export function setBuenaTierraLeader(memberId) {
    return setDoc(doc(db, 'buenaTierraSettings', 'main'), { leader_member_id: memberId }, { merge: true })
        .catch(err => console.error('No se pudo asignar el líder de Buena Tierra', err))
}

// Visitantes cuya PRIMERA asistencia registrada ocurrió en el servicio
// dado — para la presentación de bienvenida y el panel de consulta rápida
// del Equipo de Bienvenida durante el culto. Si ya tenían asistencias
// previas (no es su primera vez), no aparecen aquí aunque hayan asistido.
export function getNewVisitorsForService(serviceId) {
    if (!serviceId) return []
    return getAttendancesByService(serviceId)
        .map(att => {
            const member = getMemberById(att.member_id)
            if (!member || member.member_type !== 'Visitante') return null
            const allAttendances = getAttendancesByMember(member.id)
            const isFirstEver = allAttendances.length === 1 && allAttendances[0].service_id === serviceId
            return isFirstEver ? member : null
        })
        .filter(Boolean)
}

export function getNewVisitorsForActiveService() {
    const activeService = getActiveService()
    return activeService ? getNewVisitorsForService(activeService.id) : []
}

export function findAttendanceByMemberAndService(memberId, serviceId) {
    return ATTENDANCES.find(a => a.member_id === memberId && a.service_id === serviceId && !a.is_cancelled) || null
}

export function getUsers() { return [...USERS] }

export function getUserById(id) { return USERS.find(u => u.id === id) || null }

export function getUserByEmail(email) {
    if (!email) return null
    return USERS.find(u => u.email && u.email.toLowerCase() === email.toLowerCase()) || null
}

function userDocRef(id) { return doc(db, 'users', id) }

export function createUser(data) {
    const email = (data.email || '').trim().toLowerCase()
    if (getUserByEmail(email)) {
        return { error: 'Ya existe un usuario con ese correo electrónico' }
    }
    const newUser = {
        id: `user-${Date.now()}`,
        email,
        role: data.role,
        name: data.name,
        member_id: data.member_id || null,
        photo_url: null,
        church_id: CURRENT_CHURCH_ID,
    }
    USERS = [...USERS, newUser]
    const { id, ...rest } = newUser
    setDoc(userDocRef(id), rest).catch(err => console.error('No se pudo guardar el usuario', err))
    setDoc(doc(db, 'userLookup', email), { user_id: id, church_id: CURRENT_CHURCH_ID }).catch(err => console.error('No se pudo indexar el usuario', err))
    return { data: newUser }
}

// ---- Presencia ("quién está conectado ahora") ----
// Mientras la app está abierta, AuthContext llama a esto periódicamente para
// marcar la última vez que el usuario estuvo activo. Se considera "en línea"
// a quien tenga un latido dentro de los últimos ONLINE_THRESHOLD_MS.
const ONLINE_THRESHOLD_MS = 2 * 60 * 1000

export function updateLastSeen(userId) {
    const index = USERS.findIndex(u => u.id === userId)
    if (index === -1) return
    const now = new Date().toISOString()
    const updated = { ...USERS[index], last_seen: now }
    USERS = USERS.map((u, i) => (i === index ? updated : u))
    updateDoc(userDocRef(userId), { last_seen: now }).catch(err => console.error('No se pudo actualizar la presencia', err))
}

export function isUserOnline(user) {
    if (!user?.last_seen) return false
    return Date.now() - new Date(user.last_seen).getTime() < ONLINE_THRESHOLD_MS
}

// ---- Chats en vivo (en tiempo real vía Firestore) ----
// A diferencia del chat por grupo (que aún vive en localStorage con polling),
// estos se sincronizan directo con Firestore para que los mensajes lleguen
// de inmediato a todos los conectados, sin refrescar. Cada canal es una
// colección de Firestore independiente (mismo esquema de mensaje).
function createChatChannel(collectionName) {
    return {
        listen(callback) {
            const q = query(collection(db, collectionName), orderBy('created_at', 'asc'), limit(200))
            return onSnapshot(q, (snap) => {
                callback(snap.docs.map(d => ({ id: d.id, ...d.data() })))
            }, (err) => console.error(`Error sincronizando el chat (${collectionName})`, err))
        },
        send({ content, sender_id, sender_name, sender_photo, sender_uid, media_url, media_type }) {
            const messagesRef = collection(db, collectionName)
            setDoc(doc(messagesRef), {
                content: content || '',
                sender_id,
                sender_name,
                sender_photo: sender_photo || null,
                // uid real de Firebase Auth (no el id interno de la app) — es
                // contra lo que compara la regla de seguridad para saber si
                // quien borra es el dueño del mensaje.
                sender_uid: sender_uid || null,
                media_url: media_url || null,
                media_type: media_type || null,
                created_at: new Date().toISOString(),
            }).catch(err => console.error(`No se pudo enviar el mensaje (${collectionName})`, err))
        },
        // El dueño del mensaje o un administrador pueden borrarlo (ver regla
        // de seguridad de generalMessages/radioMessages en firestore.rules).
        delete(messageId) {
            return deleteDoc(doc(db, collectionName, messageId))
                .catch(err => console.error(`No se pudo borrar el mensaje (${collectionName})`, err))
        },
        // Borra TODOS los mensajes del canal de una vez (limpieza manual).
        async clearAll() {
            const snap = await getDocs(collection(db, collectionName))
            await Promise.all(snap.docs.map(d => deleteDoc(d.ref)))
        },
    }
}

const generalChat = createChatChannel('generalMessages')
export const listenToGeneralMessages = generalChat.listen
export const sendGeneralMessage = generalChat.send
export const deleteGeneralMessage = generalChat.delete
export const clearGeneralMessages = generalChat.clearAll

const radioChat = createChatChannel('radioMessages')
export const listenToRadioMessages = radioChat.listen
export const deleteRadioMessage = radioChat.delete
export const clearRadioMessages = radioChat.clearAll
export const sendRadioMessage = radioChat.send

// ---- Líder asignado por ministerio (Jóvenes, Damas, etc.) ----
// Se guarda por el campo booleano del grupo (OPERATIONAL_GROUPS.field, ej.
// 'grupo_jovenes') para poder resolverlo con la misma clave que usa el
// registro de ofrenda (ver ministryOfferings más abajo y firestore.rules).
// Es ADITIVO al criterio anterior (member_type === 'Líder' + estar en el
// grupo) — un administrador puede además asignar explícitamente a alguien
// como el líder de ese ministerio en particular.
export function subscribeGroupSettings(field, callback) {
    return onSnapshot(doc(db, 'groupSettings', field), (snap) => {
        callback(snap.exists() ? snap.data() : { leader_member_id: null })
    }, (err) => console.error('Error sincronizando el líder del ministerio', err))
}

export function setGroupLeader(field, memberId) {
    return setDoc(doc(db, 'groupSettings', field), { leader_member_id: memberId }, { merge: true })
        .catch(err => console.error('No se pudo asignar el líder del ministerio', err))
}

// ---- Ofrendas de ministerio (registro interno, independiente de Finanzas) ----
// scopeKey identifica dónde se registró: 'grupo:<field>' (Jóvenes, Damas,
// Caballeros, etc.), 'buena-tierra:<classId>' o 'escuela:<level>'. Es un
// cuaderno de control que lleva cada líder para su propio ministerio — NO
// alimenta ni reemplaza los registros confidenciales de ofrendas/diezmos
// del Tesorero (colecciones offerings/tithes, ver firestore.rules).
export function subscribeMinistryOfferings(scopeKey, callback) {
    const q = query(collection(db, 'ministryOfferings'), where('scope_key', '==', scopeKey), orderBy('date', 'desc'))
    return onSnapshot(q, (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    }, (err) => console.error('Error sincronizando la ofrenda del ministerio', err))
}

export function addMinistryOffering(scopeKey, { amount, date, notes, registered_by, registered_by_uid }) {
    const ref = doc(collection(db, 'ministryOfferings'))
    return setDoc(ref, {
        scope_key: scopeKey,
        amount: Number(amount) || 0,
        date,
        notes: notes || '',
        registered_by: registered_by || 'Sistema',
        registered_by_uid: registered_by_uid || null,
        created_at: new Date().toISOString(),
    }).catch(err => console.error('No se pudo guardar la ofrenda', err))
}

export function deleteMinistryOffering(id) {
    return deleteDoc(doc(db, 'ministryOfferings', id)).catch(err => console.error('No se pudo borrar la ofrenda', err))
}

// ---- Biblia colaborativa (destacar y comentar versículos) ----
// Se consulta solo el capítulo que se está leyendo (no toda la Biblia de una
// vez) para que esto siga siendo liviano sin importar cuánto crezca el uso.
// El destacado es independiente de la traducción (aplica al versículo en sí,
// no al texto exacto de una traducción), por eso la clave es libro+capítulo+
// versículo. El id del destacado es determinístico (libro-capítulo-versículo-
// uid) para poder alternarlo (crear/borrar) sin tener que buscarlo antes.
export function subscribeBibleAnnotations(bookId, chapter, callback) {
    let highlights = []
    let comments = []
    const emit = () => callback({ highlights, comments })

    const highlightsQuery = query(collection(db, 'bibleHighlights'),
        where('book_id', '==', bookId), where('chapter', '==', chapter))
    const unsubHighlights = onSnapshot(highlightsQuery, (snap) => {
        highlights = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        emit()
    }, (err) => console.error('Error sincronizando los destacados', err))

    const commentsQuery = query(collection(db, 'bibleComments'),
        where('book_id', '==', bookId), where('chapter', '==', chapter), orderBy('created_at', 'asc'))
    const unsubComments = onSnapshot(commentsQuery, (snap) => {
        comments = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        emit()
    }, (err) => console.error('Error sincronizando los comentarios', err))

    return () => { unsubHighlights(); unsubComments() }
}

// Si el usuario ya había destacado este versículo, lo quita; si no, lo agrega.
// color: uno de los ids de HIGHLIGHT_COLORS (ver BibliaPage.jsx). Si ya
// tenía destacado este versículo con ese MISMO color, lo quita (permite
// destacar/quitar); si lo tenía con otro color, solo cambia el color.
export function setVerseHighlight(bookId, chapter, verse, { auth_uid, name, color, currentColor }) {
    const id = `${bookId}-${chapter}-${verse}-${auth_uid}`
    const ref = doc(db, 'bibleHighlights', id)
    if (currentColor === color) {
        return deleteDoc(ref).catch(err => console.error('No se pudo quitar el destacado', err))
    }
    return setDoc(ref, {
        book_id: bookId,
        chapter,
        verse,
        color,
        author_uid: auth_uid,
        author_name: name,
        created_at: new Date().toISOString(),
    }, { merge: true }).catch(err => console.error('No se pudo destacar el versículo', err))
}

export function addVerseComment(bookId, chapter, verse, { content, author_id, author_name, author_photo, author_uid }) {
    const ref = doc(collection(db, 'bibleComments'))
    return setDoc(ref, {
        book_id: bookId,
        chapter,
        verse,
        content,
        author_id,
        author_name,
        author_photo: author_photo || null,
        author_uid,
        created_at: new Date().toISOString(),
    }).catch(err => console.error('No se pudo publicar el comentario', err))
}

// El dueño del comentario o un administrador pueden borrarlo (ver regla de
// seguridad de bibleComments en firestore.rules).
export function deleteVerseComment(id) {
    return deleteDoc(doc(db, 'bibleComments', id)).catch(err => console.error('No se pudo borrar el comentario', err))
}

// ---- Foro abierto (preguntas de la congregación, anónimas o no) ----
// Igual que los chats en vivo, se sincroniza directo con Firestore para que
// las preguntas y respuestas aparezcan de inmediato a todos. Las respuestas
// viven en una colección plana aparte (sin subcolecciones, siguiendo el
// mismo patrón que el resto de la app) y se filtran por post_id en memoria.
export function listenToForumPosts(callback) {
    const q = query(collection(db, 'forumPosts'), orderBy('created_at', 'desc'), limit(200))
    return onSnapshot(q, (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    }, (err) => console.error('Error sincronizando el foro', err))
}

export function createForumPost({ content, authorId, authorName, isAnonymous }) {
    const postsRef = collection(db, 'forumPosts')
    return setDoc(doc(postsRef), {
        content,
        author_id: authorId,
        author_name: isAnonymous ? null : authorName,
        is_anonymous: !!isAnonymous,
        created_at: new Date().toISOString(),
    }).catch(err => console.error('No se pudo publicar la pregunta', err))
}

export function deleteForumPost(id) {
    return deleteDoc(doc(db, 'forumPosts', id)).catch(err => console.error('No se pudo eliminar la pregunta', err))
}

export function listenToForumReplies(callback) {
    const q = query(collection(db, 'forumReplies'), orderBy('created_at', 'asc'), limit(500))
    return onSnapshot(q, (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    }, (err) => console.error('Error sincronizando respuestas del foro', err))
}

export function createForumReply({ postId, content, authorId, authorName, isAnonymous }) {
    const repliesRef = collection(db, 'forumReplies')
    return setDoc(doc(repliesRef), {
        post_id: postId,
        content,
        author_id: authorId,
        author_name: isAnonymous ? null : authorName,
        is_anonymous: !!isAnonymous,
        created_at: new Date().toISOString(),
    }).catch(err => console.error('No se pudo publicar la respuesta', err))
}

export function deleteForumReply(id) {
    return deleteDoc(doc(db, 'forumReplies', id)).catch(err => console.error('No se pudo eliminar la respuesta', err))
}

// Guarda el token de notificaciones push (FCM) del dispositivo actual en el
// usuario, para que la función en la nube pueda enviarle notificaciones.
// Un mismo usuario puede tener varios tokens (uno por dispositivo/navegador).
export function saveFcmToken(userId, token) {
    const index = USERS.findIndex(u => u.id === userId)
    if (index === -1) return
    const existingTokens = USERS[index].fcm_tokens || []
    if (existingTokens.includes(token)) return
    const updated = { ...USERS[index], fcm_tokens: [...existingTokens, token] }
    USERS = USERS.map((u, i) => (i === index ? updated : u))
    updateDoc(userDocRef(userId), { fcm_tokens: arrayUnion(token) }).catch(err => console.error('No se pudo guardar el token de notificaciones', err))
}

// ---- Vinculación de cuentas Firebase (Google / correo-contraseña) ----
// Cuando alguien inicia sesión por primera vez con una cuenta real (Google o
// registro con correo), se busca un usuario existente por correo (p. ej. las
// cuentas de administrador/controlador ya definidas). Si no existe, se busca
// o crea el miembro correspondiente y se genera un usuario nuevo con rol
// "attendee" por defecto; el administrador puede luego cambiarle el rol
// desde la sección Usuarios.
// ---- Espejo uid -> rol para las reglas de seguridad de Firestore ----
// Los documentos de "users" están indexados por un id interno de la app
// (p. ej. "user-1730..."), no por el uid de Firebase Auth, así que las
// reglas de seguridad no pueden usar get(/databases/.../users/$(uid)) para
// saber el rol de quien hace la petición. Por eso existe "userRoles", una
// colección aparte indexada por uid, que solo guarda el rol — la usan las
// reglas para restringir Finanzas (ofrendas/diezmos) al rol tesorero, sin
// excepción ni siquiera para administradores.
//
// El cliente YA NO escribe esta colección directamente (antes lo hacía
// aquí, y esa escritura sin restricción era justamente la falla de
// seguridad que le permitía a cualquier usuario autoasignarse el rol
// Tesorero). Ahora se mantiene sincronizada desde el backend: la función
// syncUserRoleOnUserWrite la actualiza automáticamente cada vez que cambia
// el documento de "users" (alta de cuenta nueva o cuenta antigua que recién
// consigue su auth_uid), y la función setUserRole la actualiza cuando un
// administrador cambia el rol de alguien (ver src/pages/admin/UsersPage.jsx).

// churchId: a qué iglesia pertenece este alta (ya resuelta por AuthContext
// antes de llamar esto — ver resolveChurchIdForLogin). Si la cuenta ya
// existía, se ignora (una cuenta no cambia de iglesia solo por iniciar
// sesión desde otro link).
export function createOrGetUserForFirebaseAccount({ uid, email: rawEmail, displayName, photoURL, churchId }) {
    const email = (rawEmail || '').trim().toLowerCase()
    const existingUser = getUserByEmail(email)
    if (existingUser) {
        const patch = {}
        if (photoURL && existingUser.photo_url !== photoURL) patch.photo_url = photoURL
        if (uid && existingUser.auth_uid !== uid) patch.auth_uid = uid
        if (Object.keys(patch).length > 0) {
            const updated = { ...existingUser, ...patch }
            USERS = USERS.map(u => (u.id === existingUser.id ? updated : u))
            updateDoc(userDocRef(existingUser.id), patch).catch(err => console.error('No se pudo sincronizar el usuario', err))
            return updated
        }
        return { ...existingUser }
    }

    let member = getMemberByEmail(email)
    if (!member) {
        member = createMember({
            full_name: displayName || email,
            email,
            phone: '',
            birth_date: '',
            gender: '',
            civil_status: '',
            member_type: 'Visitante',
            photo_url: photoURL || null,
            groups: [],
            church_id: churchId,
        })
    }

    const newUser = {
        id: `user-${Date.now()}`,
        email,
        role: 'attendee',
        name: displayName || member.full_name,
        member_id: member.id,
        photo_url: photoURL || null,
        auth_uid: uid || null,
        church_id: churchId,
    }
    USERS = [...USERS, newUser]
    const { id, ...rest } = newUser
    setDoc(userDocRef(id), rest).catch(err => console.error('No se pudo guardar el usuario', err))
    setDoc(doc(db, 'userLookup', email), { user_id: id, church_id: churchId }).catch(err => console.error('No se pudo indexar el usuario', err))
    return { ...newUser }
}

// Resuelve a qué iglesia pertenece (o va a pertenecer) una sesión, SIN
// depender de ninguna caché sincronizada de otras iglesias — evita bajar el
// directorio de usuarios de todas las iglesias al navegador solo para hacer
// esta búsqueda. pendingChurchSlug viene de una URL /registro/:slug (alta
// nueva en una iglesia específica); si no hay nada de eso, se preserva el
// comportamiento de siempre (login/registro sin parámetro → Refugio).
export async function resolveChurchIdForLogin(email, pendingChurchSlug) {
    if (email) {
        try {
            const lookupSnap = await getDoc(doc(db, 'userLookup', email))
            if (lookupSnap.exists()) return lookupSnap.data().church_id || 'refugio'
        } catch (err) {
            // No se deja sin resolver por un tropiezo de red/permiso puntual
            // — mejor caer al valor por defecto (registrado abajo para poder
            // diagnosticarlo) que dejar a alguien de una iglesia real viendo
            // el menú reducido de una iglesia sin migrar.
            console.error('No se pudo resolver la iglesia por userLookup, usando refugio por defecto', err)
        }
    }
    if (pendingChurchSlug) {
        const church = await getChurchBySlug(pendingChurchSlug)
        if (church) return church.id
    }
    return 'refugio'
}

// Nota: para cambiar el ROL de una cuenta que ya inició sesión, usar la
// función en la nube setUserRole en vez de esto (ver UsersPage.jsx) — este
// helper sigue sirviendo para el resto de los campos del perfil (nombre,
// vínculo a miembro, tokens, etc.).
export function updateUserProfile(userId, data) {
    const index = USERS.findIndex(u => u.id === userId)
    if (index === -1) return null
    const updated = { ...USERS[index], ...data }
    USERS = USERS.map((u, i) => (i === index ? updated : u))
    updateDoc(userDocRef(userId), data).catch(err => console.error('No se pudo sincronizar el usuario', err))
    return { ...updated }
}

export function getSystemSettings() { return { ...SYSTEM_SETTINGS } }

export function updateSystemSettings(data) {
    Object.assign(SYSTEM_SETTINGS, data)
    return { ...SYSTEM_SETTINGS }
}

// ---- Matriz de permisos (editable por el admin) ----
// Cubre solo los permisos de la tabla que NO son un límite de seguridad
// fijo (ver firestore.rules: hasDynamicPermission y los comentarios en cada
// regla que la usa). Admin siempre tiene estos permisos y Asistente nunca
// los tiene — este documento solo decide si Controlador/Tesorero/Bienvenida
// también los tienen.
function rolePermissionsDocRef() { return doc(db, 'settings', 'rolePermissions') }

export function subscribeRolePermissions(callback) {
    return onSnapshot(rolePermissionsDocRef(), (snap) => {
        callback(snap.exists() ? snap.data() : {})
    }, (err) => console.error('Error sincronizando la matriz de permisos', err))
}

export function setRolePermission(permissionKey, role, value) {
    return setDoc(rolePermissionsDocRef(), { [permissionKey]: { [role]: value } }, { merge: true })
        .catch(err => console.error('No se pudo actualizar el permiso', err))
}

export function getAttendanceStats() {
    const activeService = getActiveService()
    const todayAttendances = getAttendancesByService(activeService.id)
    const lastWeekService = SERVICES[1]
    const lastWeekAttendances = lastWeekService ? getAttendancesByService(lastWeekService.id) : []

    const totalToday = todayAttendances.length
    const totalLastWeek = lastWeekAttendances.length
    const percentChange = totalLastWeek > 0 ? Math.round(((totalToday - totalLastWeek) / totalLastWeek) * 100) : 0

    const activeMembers = MEMBERS.filter(m => m.is_active).length
    const newMembersThisMonth = MEMBERS.filter(m => {
        const created = new Date(m.created_at)
        const now = new Date()
        return created.getMonth() === now.getMonth() && created.getFullYear() === now.getFullYear()
    }).length

    return { totalToday, totalLastWeek, percentChange, activeMembers, newMembersThisMonth }
}

export function getMonthlyTrend() {
    const months = []
    const now = new Date()

    for (let i = 2; i >= 0; i--) {
        const month = new Date(now.getFullYear(), now.getMonth() - i, 1)
        const monthName = month.toLocaleDateString('es', { month: 'short', year: 'numeric' })
        const monthServices = SERVICES.filter(s => {
            const d = new Date(s.service_date)
            return d.getMonth() === month.getMonth() && d.getFullYear() === month.getFullYear()
        })
        const weeklyData = monthServices.map(s => {
            const atts = getAttendancesByService(s.id)
            return atts.length
        })
        months.push({ month: monthName, weeklyData, total: weeklyData.reduce((a, b) => a + b, 0), average: weeklyData.length > 0 ? Math.round(weeklyData.reduce((a, b) => a + b, 0) / weeklyData.length) : 0 })
    }

    return months
}

// ============== ESCUELA DEL DISCÍPULO ==============

// Temario real, extraído del índice de cada guía del discípulo (PDF en /Escuela del discipulo)
export const ESCUELA_CURRICULUM = {
    1: [
        { number: 1, title: 'El corazón y propósito de la Biblia' },
        { number: 2, title: '¿Cómo obtuvimos la Biblia?' },
        { number: 3, title: 'Conociendo mi Biblia: Antiguo Testamento' },
        { number: 4, title: 'Conociendo mi Biblia: Nuevo Testamento' },
        { number: 5, title: 'Usando mi Biblia' },
        { number: 6, title: 'Siendo hacedores de su Palabra' },
        { number: 7, title: 'Ser un discípulo' },
        { number: 8, title: '¿Qué caracteriza la vida de un cristiano?' },
    ],
    2: [
        { number: 1, title: 'Pecado' },
        { number: 2, title: 'Arrepentimiento' },
        { number: 3, title: 'Salvación' },
        { number: 4, title: 'Fe' },
        { number: 5, title: 'Ser hijo de Dios: derechos y deberes' },
        { number: 6, title: 'Persona y obra del Espíritu Santo' },
        { number: 7, title: 'La iglesia, el cuerpo de Cristo' },
        { number: 8, title: 'Mayordomía cristiana' },
        { number: 9, title: 'Bautismo y Santa Cena' },
        { number: 10, title: 'Oración e Imposición de Manos' },
        { number: 11, title: 'Ayuno y tiempo devocional' },
        { number: 12, title: 'Alabanza y Adoración' },
        { number: 13, title: 'La familia cristiana' },
        { number: 14, title: 'La influencia social de la Iglesia' },
        { number: 15, title: 'El propósito final de Dios' },
        { number: 16, title: 'La Gran Comisión' },
    ],
    3: [
        { number: 1, title: 'Raíces Profundas' },
        { number: 2, title: 'La Reforma Protestante y su Legado' },
        { number: 3, title: 'Surgimiento del Movimiento Metodista' },
        { number: 4, title: 'Inicios de la Iglesia Metodista Libre' },
        { number: 5, title: 'Doctrina Central del Metodismo Libre I: Artículos de Fe' },
        { number: 6, title: 'Doctrina Central del Metodismo Libre II: Salvación' },
        { number: 7, title: 'Doctrina Central del Metodismo Libre III: Gracia y Santificación' },
        { number: 8, title: '¿Cómo Interpretamos la Biblia? I' },
        { number: 9, title: '¿Cómo Interpretamos la Biblia? II' },
        { number: 10, title: 'Organización Metodista Libre' },
        { number: 11, title: 'Libro de Disciplina' },
        { number: 12, title: 'El Estilo Metodista Libre' },
        { number: 13, title: 'Principios Prácticos Metodistas Libre' },
        { number: 14, title: 'La Conciencia Metodista Libre' },
        { number: 15, title: 'Visión y Misión Metodista Libre' },
        { number: 16, title: 'La Esencia de Nuestra Iglesia – Un Refugio para la Familia' },
    ],
}

export const ESCUELA_GUIDE_URLS = {
    1: '/guias/nivel-1.pdf',
    2: '/guias/nivel-2.pdf',
    3: '/guias/nivel-3.pdf',
}

function generateEscuelaClasses() {
    const classes = [];
    let idCounter = 1;

    // We'll distribute dates going backward from today so they look realistic
    const today = new Date();
    today.setDate(today.getDate() - today.getDay() - 1); // Last Saturday

    Object.entries(ESCUELA_CURRICULUM).forEach(([levelStr, curriculumClasses]) => {
        const level = parseInt(levelStr)
        curriculumClasses.forEach(({ number, title }) => {
            const classDate = new Date(today);
            classDate.setDate(classDate.getDate() - (40 - idCounter) * 7); // Distribute backwards

            classes.push({
                id: `class-${idCounter++}`,
                level,
                unit: Math.ceil(number / 4),
                class_number: number,
                title: `Clase ${number}`,
                topic: title,
                class_date: classDate.toISOString().split('T')[0],
                starts_at: '09:00',
                ends_at: '11:00',
                teacher: number % 2 === 0 ? 'Pastora Lucía Ramírez' : 'Pastor David Hernández',
                created_at: classDate.toISOString()
            });
        })
    });
    return classes;
}

const ESCUELA_CLASSES = generateEscuelaClasses();

const ESCUELA_ATTENDANCES = []

// Pre-enroll members con levels (incluye importados desde "Inscripción de escuela de discipulos.xlsx")
const ESCUELA_ENROLLMENTS = [
    { member_id: '1', level: 1 },
    { member_id: '2', level: 2 },
    { member_id: '3', level: 3 },
    { member_id: '4', level: 1 },
    { member_id: '9', level: 2 },
    { member_id: '10', level: 3 },
    { member_id: '13', level: 1 },
    { member_id: '14', level: 1 },
    { member_id: '15', level: 2 },
    { member_id: '16', level: 2 },
    { member_id: '17', level: 2 },
    { member_id: '18', level: 2 },
    { member_id: '19', level: 2 },
    { member_id: '20', level: 2 },
    { member_id: '21', level: 2 },
    { member_id: '22', level: 2 },
    { member_id: '23', level: 2 },
    { member_id: '24', level: 2 },
    { member_id: '25', level: 2 },
    { member_id: '26', level: 2 },
    { member_id: '27', level: 2 },
    { member_id: '28', level: 2 },
    { member_id: '29', level: 2 },
    { member_id: '30', level: 2 },
    { member_id: '31', level: 2 },
    { member_id: '32', level: 2 },
    { member_id: '33', level: 2 },
    { member_id: '34', level: 2 },
    { member_id: '35', level: 3 },
    { member_id: '36', level: 3 },
    { member_id: '37', level: 3 },
    { member_id: '38', level: 3 },
    { member_id: '39', level: 3 },
    { member_id: '40', level: 3 },
    { member_id: '41', level: 3 },
    { member_id: '42', level: 3 },
]

// Generate some past attendance for enrolled members
let escAttIdCounter = 1
ESCUELA_ENROLLMENTS.forEach(enrollment => {
    const memberClasses = ESCUELA_CLASSES.filter(c => c.level === enrollment.level)
    memberClasses.forEach(cls => {
        if (Math.random() > 0.3) {
            ESCUELA_ATTENDANCES.push({
                id: `esc-att-${escAttIdCounter++}`,
                member_id: enrollment.member_id,
                class_id: cls.id,
                check_in_time: new Date(cls.class_date + 'T09:15:00').toISOString(),
                created_at: new Date(cls.class_date + 'T09:15:00').toISOString(),
            })
        }
    })
})

// Mark enrolled members in MEMBERS
ESCUELA_ENROLLMENTS.forEach(e => {
    const member = MEMBERS.find(m => m.id === e.member_id)
    if (member) {
        member.escuela_discipulo = true
        member.escuela_discipulo_level = e.level
    }
})

export function getEscuelaClasses(level) {
    if (level) return ESCUELA_CLASSES.filter(c => c.level === level)
    return [...ESCUELA_CLASSES]
}

export function createEscuelaClass(data) {
    const newClass = { ...data, id: `class-${ESCUELA_CLASSES.length + 1}`, created_at: new Date().toISOString() }
    ESCUELA_CLASSES.push(newClass)
    return newClass
}

export function getEscuelaEnrollments() { return [...ESCUELA_ENROLLMENTS] }

export function enrollInEscuela(memberId, level) {
    const existing = ESCUELA_ENROLLMENTS.find(e => e.member_id === memberId)
    if (existing) {
        existing.level = level
    } else {
        ESCUELA_ENROLLMENTS.push({ member_id: memberId, level })
    }
    patchMember(memberId, { escuela_discipulo: true, escuela_discipulo_level: level })
    return { member_id: memberId, level }
}

export function removeFromEscuela(memberId) {
    const idx = ESCUELA_ENROLLMENTS.findIndex(e => e.member_id === memberId)
    if (idx !== -1) ESCUELA_ENROLLMENTS.splice(idx, 1)
    patchMember(memberId, { escuela_discipulo: false, escuela_discipulo_level: null })
}

export function getEscuelaAttendances(classId) {
    return ESCUELA_ATTENDANCES.filter(a => a.class_id === classId)
}

export function getEscuelaAttendancesByMember(memberId) {
    return ESCUELA_ATTENDANCES.filter(a => a.member_id === memberId)
}

export function registerEscuelaAttendance(memberId, classId, modality = 'presencial') {
    const existing = ESCUELA_ATTENDANCES.find(a => a.member_id === memberId && a.class_id === classId)
    if (existing) return { error: 'Ya registrado en esta clase' }

    const attendance = {
        id: `esc-att-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        member_id: memberId,
        class_id: classId,
        modality,
        check_in_time: new Date().toISOString(),
        created_at: new Date().toISOString(),
    }
    ESCUELA_ATTENDANCES.push(attendance)
    return { data: attendance }
}

// ============== REFUGIOS (GRUPOS PEQUEÑOS / CÉLULAS) ==============
// Sincronizado con Firestore (antes vivía solo en memoria y se perdía al
// recargar la página) — ver startCoreDataSync más abajo, gated a Refugio
// igual que el resto de las funciones de ministerio todavía no migradas a
// multi-iglesia.
let REFUGIOS = []
let REFUGIO_ENROLLMENTS = []

function refugioDocRef(id) { return doc(db, 'refugios', id) }
function refugioEnrollmentDocRef(memberId) { return doc(db, 'refugioEnrollments', memberId) }

export function getRefugios() { return [...REFUGIOS] }

export function getRefugioById(id) { return REFUGIOS.find(r => r.id === id) || null }

export function createRefugio(data) {
    const id = `refugio-${Date.now()}`
    const newRefugio = { ...data, id, created_at: new Date().toISOString() }
    REFUGIOS = [...REFUGIOS, newRefugio]
    const { id: _id, ...rest } = newRefugio
    setDoc(refugioDocRef(id), rest).catch(err => console.error('No se pudo guardar el refugio', err))
    return newRefugio
}

export function updateRefugio(id, data) {
    const index = REFUGIOS.findIndex(r => r.id === id)
    if (index === -1) return null
    const updated = { ...REFUGIOS[index], ...data }
    REFUGIOS = REFUGIOS.map((r, i) => (i === index ? updated : r))
    updateDoc(refugioDocRef(id), data).catch(err => console.error('No se pudo sincronizar el refugio', err))
    return updated
}

export function deleteRefugio(id) {
    const index = REFUGIOS.findIndex(r => r.id === id)
    if (index === -1) return false
    REFUGIOS = REFUGIOS.filter(r => r.id !== id)
    deleteDoc(refugioDocRef(id)).catch(err => console.error('No se pudo borrar el refugio', err))

    const toRemove = REFUGIO_ENROLLMENTS.filter(e => e.refugio_id === id)
    REFUGIO_ENROLLMENTS = REFUGIO_ENROLLMENTS.filter(e => e.refugio_id !== id)
    toRemove.forEach(e => {
        // Se queda en la lista general (grupo_refugios sigue true) — solo
        // pierde la asignación al refugio específico que se borró.
        deleteDoc(refugioEnrollmentDocRef(e.member_id)).catch(err => console.error('No se pudo borrar la inscripción', err))
    })
    return true
}

export function getRefugioEnrollments() { return [...REFUGIO_ENROLLMENTS] }

export function enrollInRefugio(memberId, refugioId) {
    const existing = REFUGIO_ENROLLMENTS.find(e => e.member_id === memberId)
    const entry = { member_id: memberId, refugio_id: refugioId }
    REFUGIO_ENROLLMENTS = existing
        ? REFUGIO_ENROLLMENTS.map(e => (e.member_id === memberId ? entry : e))
        : [...REFUGIO_ENROLLMENTS, entry]
    setDoc(refugioEnrollmentDocRef(memberId), { refugio_id: refugioId }).catch(err => console.error('No se pudo guardar la inscripción', err))
    patchMember(memberId, { grupo_refugios: true })
    return entry
}

export function removeFromRefugio(memberId) {
    REFUGIO_ENROLLMENTS = REFUGIO_ENROLLMENTS.filter(e => e.member_id !== memberId)
    deleteDoc(refugioEnrollmentDocRef(memberId)).catch(err => console.error('No se pudo borrar la inscripción', err))
    patchMember(memberId, { grupo_refugios: false })
}

export function getMemberRefugio(memberId) {
    const enrollment = REFUGIO_ENROLLMENTS.find(e => e.member_id === memberId)
    if (!enrollment) return null
    const refugio = REFUGIOS.find(r => r.id === enrollment.refugio_id)
    if (!refugio) return null
    const leader = refugio.leader_member_id ? MEMBERS.find(m => m.id === refugio.leader_member_id) : null
    return { refugio, leaderName: leader ? leader.full_name : null }
}

// Lista general de Refugios: miembros marcados como parte del ministerio
// (grupo_refugios) que TODAVÍA no tienen una inscripción a un refugio
// específico — permite anotar el interés de alguien antes de saber a cuál
// asignarlo.
export function getRefugiosGeneralPool() {
    const enrolledIds = new Set(REFUGIO_ENROLLMENTS.map(e => e.member_id))
    return MEMBERS.filter(m => m.grupo_refugios && !enrolledIds.has(m.id))
}

export function addMemberToRefugiosGeneral(memberId) {
    patchMember(memberId, { grupo_refugios: true })
}

// Solo tiene sentido para alguien de la lista general (sin refugio
// asignado todavía) — a quien ya tiene uno se le quita con removeFromRefugio.
export function removeMemberFromRefugiosGeneral(memberId) {
    patchMember(memberId, { grupo_refugios: false })
}

// ============== HOJA DE VIDA (MEMBER PROFILES) ==============

let MEMBER_PROFILES = {
    '1': { member_id: '1', address: 'Av. Busch #234, Zona Central', occupation: 'Profesora', ministry: 'Alabanza', baptized: true, baptism_date: '2010-05-20', family_info: 'Esposo: Juan García, Hijos: Pablo (12), Sofía (8)', emergency_contact: 'Juan García', emergency_phone: '+591 789-4321', blood_type: 'O+', allergies: 'Ninguna' },
    '2': { member_id: '2', address: 'Calle Litoral #78, Zona Sur', occupation: 'Ingeniero de Sistemas', ministry: 'Multimedia', baptized: true, baptism_date: '2015-11-10', family_info: 'Soltero', emergency_contact: 'Rosa Ruiz', emergency_phone: '+591 789-8765', blood_type: 'A+', allergies: 'Penicilina' },
    '3': { member_id: '3', address: 'Av. 6 de Agosto #456', occupation: 'Contadora', ministry: 'Liderazgo', baptized: true, baptism_date: '2005-03-15', family_info: 'Esposo: Marcos Torrez, Hija: Camila (15)', emergency_contact: 'Marcos Torrez', emergency_phone: '+591 789-1111', blood_type: 'B+', allergies: 'Ninguna' },
}

let PROFILE_NOTES = [
    { id: 'note-1', member_id: '1', author: 'Lucía Ramírez', content: 'Interesada en participar en el ministerio de niños a partir del próximo trimestre.', created_at: '2025-12-15T10:30:00' },
    { id: 'note-2', member_id: '1', author: 'Ana Sofía Torrez', content: 'Completó el curso de liderazgo nivel 1. Excelente participación.', created_at: '2026-01-20T14:00:00' },
    { id: 'note-3', member_id: '2', author: 'Lucía Ramírez', content: 'Encargado del equipo de sonido para servicios dominicales.', created_at: '2026-02-10T09:15:00' },
    { id: 'note-4', member_id: '3', author: 'Lucía Ramírez', content: 'Líder de célula Esperanza. Reuniones semanales los miércoles.', created_at: '2025-11-05T16:45:00' },
]

const EMPTY_PROFILE = { address: '', occupation: '', ministry: '', baptized: false, baptism_date: '', family_info: '', emergency_contact: '', emergency_phone: '', blood_type: '', allergies: '' }

export function getMemberProfile(memberId) {
    return MEMBER_PROFILES[memberId] ? { ...MEMBER_PROFILES[memberId] } : { member_id: memberId, ...EMPTY_PROFILE }
}

export function updateMemberProfile(memberId, data) {
    const updated = { ...(MEMBER_PROFILES[memberId] || { member_id: memberId, ...EMPTY_PROFILE }), ...data }
    MEMBER_PROFILES = { ...MEMBER_PROFILES, [memberId]: updated }
    setDoc(doc(db, 'memberProfiles', memberId), updated).catch(err => console.error('No se pudo sincronizar la hoja de vida', err))
    return { ...updated }
}

export function getProfileNotes(memberId) {
    return PROFILE_NOTES.filter(n => n.member_id === memberId).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export function addProfileNote(memberId, authorName, content) {
    const id = `note-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const note = {
        id,
        member_id: memberId,
        author: authorName,
        content,
        created_at: new Date().toISOString(),
    }
    PROFILE_NOTES.push(note)
    const { id: _id, ...rest } = note
    setDoc(doc(db, 'profileNotes', id), rest).catch(err => console.error('No se pudo sincronizar la nota', err))
    return { ...note }
}

export function getMemberAttendanceLastYear(memberId) {
    const now = new Date()
    const months = []

    for (let i = 11; i >= 0; i--) {
        const month = new Date(now.getFullYear(), now.getMonth() - i, 1)
        const monthEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 0)
        const monthLabel = month.toLocaleDateString('es', { month: 'short', year: 'numeric' })

        const monthAttendances = ATTENDANCES.filter(a => {
            if (a.member_id !== memberId || a.is_cancelled) return false
            const checkIn = new Date(a.check_in_time)
            return checkIn >= month && checkIn <= monthEnd
        })

        const dates = monthAttendances
            .map(a => {
                const service = SERVICES.find(s => s.id === a.service_id)
                return {
                    service_id: a.service_id,
                    date: service ? service.service_date : a.check_in_time.split('T')[0],
                    check_in_time: a.check_in_time,
                    method: a.method,
                }
            })
            .sort((a, b) => new Date(a.date) - new Date(b.date))

        months.push({ month: monthLabel, count: monthAttendances.length, dates })
    }

    return months
}

// ============== GROUP DASHBOARD (AVISOS & CHAT) ==============

let GROUP_NOTICES = [
    { 
        id: 'note-1', 
        group_id: 'jovenes', 
        title: 'Campamento Anual', 
        content: 'Recordatorio del retiro. ¡No olviden traer ropa cómoda y Biblia!', 
        author_name: 'Lucía Ramírez',
        author_id: 'user-1',
        media_url: null,
        media_type: null,
        created_at: new Date(Date.now() - 86400000).toISOString()
    }
]

const GROUP_MESSAGES = [
    { 
        id: 'msg-1', 
        group_id: 'alabanza', 
        content: '¿A qué hora ensayamos hoy?', 
        sender_name: 'Carlos Mendoza', 
        sender_id: 'user-2',
        media_url: null,
        media_type: null,
        created_at: new Date(Date.now() - 3600000).toISOString() 
    }
]

export function getGroupNotices(groupId) {
    return GROUP_NOTICES.filter(n => n.group_id === groupId).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export function broadcastNoticeToGroups(groupIds, data) {
    return groupIds.map(groupId => createGroupNotice({ ...data, group_id: groupId }))
}

// A diferencia de broadcastNoticeToGroups (que solo llega a quien tiene
// marcado alguno de los grupos elegidos), esto envía un único aviso que la
// función en la nube reparte a TODOS los usuarios con cuenta, sin mirar sus
// campos de grupo/ministerio para nada.
export function broadcastNoticeToAllUsers(data) {
    return [createGroupNotice({ ...data, group_id: null, audience: 'all', to_all_users: true })]
}

// Avisos relevantes para un miembro: los de sus propios ministerios, más los
// mensajes generales (audience: 'all', enviados a todos los grupos a la vez)
// — así también le llegan a quien todavía no está en ningún grupo.
export function getNoticesForMember(member, limit = 10) {
    const memberGroupIds = member
        ? OPERATIONAL_GROUPS.filter(g => member[g.field]).map(g => g.id)
        : []
    return GROUP_NOTICES
        .filter(n => n.audience === 'all' || memberGroupIds.includes(n.group_id))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, limit)
}

// Firestore rechaza cualquier campo en `undefined` (p. ej. created_by si el
// auth_uid todavía no llegó al estado local) con un error silencioso que el
// caller nunca ve — se reemplaza por null, que sí es un valor válido.
function sanitizeForFirestore(data) {
    const clean = {}
    for (const [key, value] of Object.entries(data)) clean[key] = value === undefined ? null : value
    return clean
}

// Devuelve { notice, writePromise } para que quien llama pueda, si le
// importa, esperar la escritura real y mostrar un error si Firestore la
// rechaza — antes se ignoraba el resultado y la UI siempre decía "enviado"
// aunque la escritura hubiera fallado.
export function createGroupNotice(rawData) {
    const data = sanitizeForFirestore(rawData)
    const id = `notice-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const newNotice = { ...data, id, created_at: new Date().toISOString() }
    GROUP_NOTICES = [...GROUP_NOTICES, newNotice]
    const writePromise = setDoc(doc(db, 'groupNotices', id), { ...data, created_at: newNotice.created_at })
    writePromise.catch(err => console.error('No se pudo sincronizar el aviso', err))
    return { notice: newNotice, writePromise }
}

export function getGroupMessages(groupId) {
    return GROUP_MESSAGES.filter(m => m.group_id === groupId).sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
}

export function sendGroupMessage(data) {
    const newMessage = {
        ...data,
        id: `msg-${GROUP_MESSAGES.length + 1}`,
        created_at: new Date().toISOString()
    }
    GROUP_MESSAGES.push(newMessage)
    return newMessage
}

// Calendario de asignaciones del Ministerio de Alabanza: un rol (Voz
// Masculina, Guitarra, etc.) asignado a un miembro para un servicio
// específico (service_id ya distingue jueves de domingo por sí solo, así
// que no hace falta modelar "semana" — cada servicio tiene su propia
// asignación por rol).
export const ALABANZA_ROLES = [
    { id: 'voz_masculina', label: 'Voz Masculina' },
    { id: 'voz_femenina_1', label: 'Voz Femenina' },
    { id: 'voz_femenina_2', label: 'Voz Femenina 2' },
    { id: 'guitarra', label: 'Guitarra Ac.' },
    { id: 'bateria', label: 'Batería' },
]

let ALABANZA_ASSIGNMENTS = []

export function getAlabanzaAssignments() { return [...ALABANZA_ASSIGNMENTS] }

export function getAlabanzaAssignmentsForService(serviceId) {
    return ALABANZA_ASSIGNMENTS.filter(a => a.service_id === serviceId)
}

// memberId === null borra la asignación (deja el rol "Sin asignar").
export function setAlabanzaAssignment(serviceId, roleId, memberId) {
    const index = ALABANZA_ASSIGNMENTS.findIndex(a => a.service_id === serviceId && a.role_id === roleId)

    if (!memberId) {
        if (index === -1) return
        const existing = ALABANZA_ASSIGNMENTS[index]
        ALABANZA_ASSIGNMENTS = ALABANZA_ASSIGNMENTS.filter((_, i) => i !== index)
        deleteDoc(doc(db, 'alabanzaAssignments', existing.id)).catch(err => console.error('No se pudo borrar la asignación de alabanza', err))
        return
    }

    if (index !== -1) {
        const updated = { ...ALABANZA_ASSIGNMENTS[index], member_id: memberId }
        ALABANZA_ASSIGNMENTS = ALABANZA_ASSIGNMENTS.map((a, i) => (i === index ? updated : a))
        updateDoc(doc(db, 'alabanzaAssignments', updated.id), { member_id: memberId }).catch(err => console.error('No se pudo sincronizar la asignación de alabanza', err))
        return
    }

    const id = `alab-${serviceId}-${roleId}`
    const newAssignment = { id, service_id: serviceId, role_id: roleId, member_id: memberId }
    ALABANZA_ASSIGNMENTS = [...ALABANZA_ASSIGNMENTS, newAssignment]
    setDoc(doc(db, 'alabanzaAssignments', id), { service_id: serviceId, role_id: roleId, member_id: memberId }).catch(err => console.error('No se pudo sincronizar la asignación de alabanza', err))
}

// Repertorio de canciones del Ministerio de Alabanza: cifrado en texto
// plano (acordes sobre la letra) + tonalidad original opcional. La
// transposición se hace en el cliente con src/lib/chordTranspose.js — no
// se guarda transpuesto, solo el original.
let ALABANZA_SONGS = []

export function getAlabanzaSongs() {
    return [...ALABANZA_SONGS].sort((a, b) => a.title.localeCompare(b.title, 'es'))
}

export function createAlabanzaSong({ title, original_key, chord_chart }) {
    const id = `song-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const newSong = { id, title, original_key: original_key || '', chord_chart, created_at: new Date().toISOString() }
    ALABANZA_SONGS = [...ALABANZA_SONGS, newSong]
    const { id: _id, ...rest } = newSong
    setDoc(doc(db, 'alabanzaSongs', id), rest).catch(err => console.error('No se pudo sincronizar la canción', err))
    return newSong
}

export function updateAlabanzaSong(id, patch) {
    const index = ALABANZA_SONGS.findIndex(s => s.id === id)
    if (index === -1) return null
    const updated = { ...ALABANZA_SONGS[index], ...patch }
    ALABANZA_SONGS = ALABANZA_SONGS.map((s, i) => (i === index ? updated : s))
    updateDoc(doc(db, 'alabanzaSongs', id), patch).catch(err => console.error('No se pudo sincronizar la canción', err))
    return updated
}

export function deleteAlabanzaSong(id) {
    ALABANZA_SONGS = ALABANZA_SONGS.filter(s => s.id !== id)
    deleteDoc(doc(db, 'alabanzaSongs', id)).catch(err => console.error('No se pudo borrar la canción', err))
}

// Repertorio (setlist) de un servicio específico: qué canciones se tocan
// ese día y quién la interpreta. Id determinístico por (servicio, canción)
// para que no se pueda agregar la misma canción dos veces al mismo servicio.
let ALABANZA_SETLISTS = []

export function getSetlistForService(serviceId) {
    return ALABANZA_SETLISTS.filter(s => s.service_id === serviceId).sort((a, b) => a.order - b.order)
}

export function getSetlistSongIds(serviceId) {
    return new Set(getSetlistForService(serviceId).map(s => s.song_id))
}

export function addSongToSetlist(serviceId, songId) {
    const id = `setlist-${serviceId}-${songId}`
    if (ALABANZA_SETLISTS.some(s => s.id === id)) return null
    const order = getSetlistForService(serviceId).length
    const newItem = { id, service_id: serviceId, song_id: songId, performer_id: null, order }
    ALABANZA_SETLISTS = [...ALABANZA_SETLISTS, newItem]
    const { id: _id, ...rest } = newItem
    setDoc(doc(db, 'alabanzaSetlists', id), rest).catch(err => console.error('No se pudo sincronizar el repertorio del servicio', err))
    return newItem
}

export function removeSongFromSetlist(id) {
    ALABANZA_SETLISTS = ALABANZA_SETLISTS.filter(s => s.id !== id)
    deleteDoc(doc(db, 'alabanzaSetlists', id)).catch(err => console.error('No se pudo quitar la canción del repertorio', err))
}

export function setSetlistPerformer(id, performerId) {
    const index = ALABANZA_SETLISTS.findIndex(s => s.id === id)
    if (index === -1) return
    const updated = { ...ALABANZA_SETLISTS[index], performer_id: performerId || null }
    ALABANZA_SETLISTS = ALABANZA_SETLISTS.map((s, i) => (i === index ? updated : s))
    updateDoc(doc(db, 'alabanzaSetlists', id), { performer_id: performerId || null }).catch(err => console.error('No se pudo sincronizar el intérprete', err))
}

export function getMemberEscuelaProgress(memberId) {
    const enrollments = getEscuelaEnrollments();
    const enrolled = enrollments.find(e => e.member_id === memberId);
    if (!enrolled) return null;

    const level = enrolled.level;
    const levelClasses = ESCUELA_CLASSES.filter(c => c.level === level);
    const totalClasses = levelClasses.length;

    const attendances = getEscuelaAttendancesByMember(memberId);
    const attendedClassIds = new Set(attendances.map(a => a.class_id));

    const history = levelClasses.map(c => ({
        ...c,
        attended: attendedClassIds.has(c.id)
    }));

    const attendedCount = history.filter(c => c.attended).length;
    const pendingCount = totalClasses - attendedCount;
    const percentage = totalClasses > 0 ? Math.round((attendedCount / totalClasses) * 100) : 0;

    const pendingClasses = history.filter(c => !c.attended).sort((a,b) => a.class_number - b.class_number);
    const currentClass = pendingClasses.length > 0 ? pendingClasses[0] : null;

    return {
        level,
        totalClasses,
        attendedCount,
        pendingCount,
        percentage,
        currentUnit: currentClass ? currentClass.unit : (totalClasses > 0 ? levelClasses[totalClasses - 1].unit : 1),
        currentClassNumber: currentClass ? currentClass.class_number : totalClasses,
        history
    };
}

// ============== ORACIONES Y GRATITUD ==============

let PRAYER_REQUESTS = [
    { id: 'prayer-1', service_id: getActiveService().id, member_id: '1', author_name: 'María García López', type: 'oracion', content: 'Por la salud de mi madre, que está pasando por un tratamiento médico.', status: 'pendiente', created_at: new Date(Date.now() - 86400000).toISOString(), answered_at: null },
    { id: 'prayer-2', service_id: getActiveService().id, member_id: '3', author_name: 'Ana Sofía Torrez', type: 'gratitud', content: 'Gracias a Dios por un nuevo trabajo después de meses buscando.', status: 'pendiente', created_at: new Date(Date.now() - 3600000).toISOString(), answered_at: null },
    { id: 'prayer-3', service_id: getActiveService().id, member_id: '9', author_name: 'Valentina Quispe', type: 'oracion', content: 'Por sabiduría en una decisión importante que debo tomar esta semana.', status: 'contestada', created_at: new Date(Date.now() - 7 * 86400000).toISOString(), answered_at: new Date(Date.now() - 86400000).toISOString() },
]

export function getPrayerRequests() {
    return [...PRAYER_REQUESTS].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export function getPrayerRequestsByService(serviceId) {
    return PRAYER_REQUESTS
        .filter(p => p.service_id === serviceId)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export function createPrayerRequest(data) {
    const id = `prayer-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const newRequest = {
        id,
        service_id: data.service_id || null,
        member_id: data.member_id || null,
        author_name: data.author_name,
        type: data.type,
        content: data.content,
        status: 'pendiente',
        related_prayer_id: data.related_prayer_id || null,
        created_at: new Date().toISOString(),
        answered_at: null,
    }
    PRAYER_REQUESTS.push(newRequest)
    const { id: _id, ...rest } = newRequest
    setDoc(doc(db, 'prayerRequests', id), rest).catch(err => console.error('No se pudo sincronizar la petición', err))
    return newRequest
}

export function getGratitudeForPrayer(prayerId) {
    return PRAYER_REQUESTS.find(p => p.related_prayer_id === prayerId) || null
}

export function markPrayerAnswered(id, gratitudeContent) {
    const request = PRAYER_REQUESTS.find(p => p.id === id)
    if (!request) return null
    request.status = 'contestada'
    request.answered_at = new Date().toISOString()
    updateDoc(doc(db, 'prayerRequests', id), { status: request.status, answered_at: request.answered_at })
        .catch(err => console.error('No se pudo sincronizar la petición contestada', err))

    let gratitude = null
    if (gratitudeContent && gratitudeContent.trim()) {
        gratitude = createPrayerRequest({
            service_id: request.service_id,
            member_id: request.member_id,
            author_name: request.author_name,
            type: 'gratitud',
            content: gratitudeContent.trim(),
            related_prayer_id: request.id,
        })
    }
    return { prayer: { ...request }, gratitude }
}

// ============== EVENTOS ==============
// Antes vivían solo en memoria (se perdían al recargar y no se veían entre
// distintos usuarios) — se sincronizan con Firestore igual que anuncios,
// siguiendo el mismo patrón (caché local + listeners + sync perezoso).

let EVENTS = []
let eventListeners = []
let eventsSyncStarted = false
let eventsLoaded = false

function notifyEventListeners() { eventListeners.forEach(fn => fn()) }
export function isEventsLoaded() { return eventsLoaded }

function startEventsSync() {
    if (eventsSyncStarted) return
    eventsSyncStarted = true
    onSnapshot(collection(db, 'events'), (snap) => {
        EVENTS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        eventsLoaded = true
        notifyEventListeners()
    }, (err) => { console.error('Error sincronizando eventos', err); eventsLoaded = true; notifyEventListeners() })
}

export function subscribeEvents(callback) {
    eventListeners.push(callback)
    startEventsSync()
    return () => { eventListeners = eventListeners.filter(fn => fn !== callback) }
}

export function getEvents() {
    return [...EVENTS].sort((a, b) => new Date(a.start_date) - new Date(b.start_date))
}

export function getEventById(id) {
    return EVENTS.find(e => e.id === id) || null
}

export function createEvent(data) {
    const id = `event-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const newEvent = {
        name: data.name,
        start_date: data.start_date,
        days: parseInt(data.days) || 1,
        starts_at: data.starts_at || '',
        ends_at: data.ends_at || '',
        location: data.location,
        maps_query: data.maps_query || data.location,
        price: data.price || 'Gratis',
        poster_url: data.poster_url || null,
        created_by: data.created_by || null,
        created_by_uid: data.created_by_uid || null,
        // "evento" normal, o "cadena" (cadena de oración/ayuno con turnos).
        event_type: data.event_type || 'evento',
        chain_start_date: data.chain_start_date || null,
        chain_end_date: data.chain_end_date || null,
        chain_mode: data.chain_mode || null, // 'day' | 'hour'
        chain_daily_start: data.chain_daily_start || null,
        chain_daily_end: data.chain_daily_end || null,
        chain_slot_hours: data.chain_slot_hours ? Number(data.chain_slot_hours) : null,
        created_at: new Date().toISOString(),
    }
    EVENTS = [...EVENTS, { id, ...newEvent }]
    setDoc(doc(db, 'events', id), newEvent).catch(err => console.error('No se pudo guardar el evento', err))
    notifyEventListeners()
    return { id, ...newEvent }
}

export function updateEvent(id, data) {
    const idx = EVENTS.findIndex(e => e.id === id)
    if (idx === -1) return null
    const updated = { ...EVENTS[idx], ...data, days: parseInt(data.days) || EVENTS[idx].days }
    EVENTS = EVENTS.map((e, i) => (i === idx ? updated : e))
    const { id: _id, ...rest } = updated
    updateDoc(doc(db, 'events', id), rest).catch(err => console.error('No se pudo actualizar el evento', err))
    notifyEventListeners()
    return updated
}

export function deleteEvent(id) {
    const idx = EVENTS.findIndex(e => e.id === id)
    if (idx === -1) return false
    EVENTS = EVENTS.filter(e => e.id !== id)
    deleteDoc(doc(db, 'events', id)).catch(err => console.error('No se pudo eliminar el evento', err))
    notifyEventListeners()
    EVENT_REGISTRATIONS.filter(r => r.event_id === id).forEach(r => {
        deleteDoc(doc(db, 'eventRegistrations', r.id)).catch(() => {})
    })
    EVENT_REGISTRATIONS = EVENT_REGISTRATIONS.filter(r => r.event_id !== id)
    return true
}

// ---- Inscripciones a Eventos ----

let EVENT_REGISTRATIONS = []
let eventRegListeners = []
let eventRegsSyncStarted = false

function notifyEventRegListeners() { eventRegListeners.forEach(fn => fn()) }

function startEventRegsSync() {
    if (eventRegsSyncStarted) return
    eventRegsSyncStarted = true
    onSnapshot(collection(db, 'eventRegistrations'), (snap) => {
        EVENT_REGISTRATIONS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        notifyEventRegListeners()
    }, (err) => console.error('Error sincronizando inscripciones a eventos', err))
}

// Igual que subscribeEvents, pero para las inscripciones — ambos se piden
// juntos desde EventsPage.jsx.
export function subscribeEventRegistrations(callback) {
    eventRegListeners.push(callback)
    startEventRegsSync()
    return () => { eventRegListeners = eventRegListeners.filter(fn => fn !== callback) }
}

export function getEventRegistrations(eventId) {
    return EVENT_REGISTRATIONS
        .filter(r => r.event_id === eventId)
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
}

export function getEventRegistrationCount(eventId) {
    return EVENT_REGISTRATIONS.filter(r => r.event_id === eventId).length
}

export function isRegisteredForEvent(eventId, memberId) {
    if (!memberId) return false
    return EVENT_REGISTRATIONS.some(r => r.event_id === eventId && r.member_id === memberId)
}

export function registerForEvent(eventId, memberId, fallbackName) {
    if (!memberId) return { error: 'No se pudo identificar tu perfil de miembro' }
    if (EVENT_REGISTRATIONS.some(r => r.event_id === eventId && r.member_id === memberId)) {
        return { error: 'Ya estás inscrito en este evento' }
    }
    const member = getMemberById(memberId)
    const id = `evreg-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const registration = {
        event_id: eventId,
        member_id: memberId,
        name: member?.full_name || fallbackName || 'Sin nombre',
        phone: member?.phone || '',
        email: member?.email || '',
        payment_method: '',
        created_at: new Date().toISOString(),
    }
    EVENT_REGISTRATIONS = [...EVENT_REGISTRATIONS, { id, ...registration }]
    setDoc(doc(db, 'eventRegistrations', id), registration).catch(err => console.error('No se pudo guardar la inscripción', err))
    notifyEventRegListeners()
    return { data: { id, ...registration } }
}

export function unregisterFromEvent(eventId, memberId) {
    const reg = EVENT_REGISTRATIONS.find(r => r.event_id === eventId && r.member_id === memberId)
    if (!reg) return false
    EVENT_REGISTRATIONS = EVENT_REGISTRATIONS.filter(r => r.id !== reg.id)
    deleteDoc(doc(db, 'eventRegistrations', reg.id)).catch(err => console.error('No se pudo cancelar la inscripción', err))
    notifyEventRegListeners()
    return true
}

export function setEventRegistrationPaymentMethod(registrationId, method) {
    const reg = EVENT_REGISTRATIONS.find(r => r.id === registrationId)
    if (!reg) return null
    const updated = { ...reg, payment_method: method }
    EVENT_REGISTRATIONS = EVENT_REGISTRATIONS.map(r => (r.id === registrationId ? updated : r))
    updateDoc(doc(db, 'eventRegistrations', registrationId), { payment_method: method }).catch(err => console.error('No se pudo actualizar el pago', err))
    notifyEventRegListeners()
    return updated
}

// ---- Cadena de oración/ayuno: turnos ----
// Los turnos NO se guardan como documentos — se calculan al vuelo a partir
// de la configuración del evento (chain_start_date/end_date/mode/etc.), como
// ya se hace con getUpcomingAlabanzaOccasions(). Cada turno tiene una key
// determinística (día: "2026-09-01"; hora: "2026-09-01_06:00") contra la que
// se guardan las inscripciones — así nunca hay que migrar turnos si cambia
// la configuración, y no hay riesgo de que un turno "huérfano" quede sin
// borrar.
export function getChainSlots(event) {
    if (event?.event_type !== 'cadena' || !event.chain_start_date || !event.chain_end_date) return []
    const [sy, sm, sd] = event.chain_start_date.split('-').map(Number)
    const [ey, em, ed] = event.chain_end_date.split('-').map(Number)
    const start = new Date(sy, sm - 1, sd)
    const end = new Date(ey, em - 1, ed)
    const slots = []
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        const dateLabel = d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' })
        if (event.chain_mode === 'hour' && event.chain_daily_start && event.chain_daily_end && event.chain_slot_hours) {
            const [startH, startMin] = event.chain_daily_start.split(':').map(Number)
            const [endH, endMin] = event.chain_daily_end.split(':').map(Number)
            const startMinutes = startH * 60 + (startMin || 0)
            const endMinutes = endH * 60 + (endMin || 0)
            const step = event.chain_slot_hours * 60
            for (let m = startMinutes; m < endMinutes; m += step) {
                const blockEnd = Math.min(m + step, endMinutes)
                const label = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
                slots.push({
                    key: `${dateStr}_${label(m)}`,
                    label: `${dateLabel} · ${label(m)} - ${label(blockEnd)}`,
                })
            }
        } else {
            slots.push({ key: dateStr, label: dateLabel })
        }
    }
    return slots
}

let CHAIN_SIGNUPS = []
let chainSignupListeners = []
let chainSignupsSyncStarted = false

function notifyChainSignupListeners() { chainSignupListeners.forEach(fn => fn()) }

function startChainSignupsSync() {
    if (chainSignupsSyncStarted) return
    chainSignupsSyncStarted = true
    onSnapshot(collection(db, 'eventChainSignups'), (snap) => {
        CHAIN_SIGNUPS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        notifyChainSignupListeners()
    }, (err) => console.error('Error sincronizando turnos de la cadena', err))
}

export function subscribeChainSignups(callback) {
    chainSignupListeners.push(callback)
    startChainSignupsSync()
    return () => { chainSignupListeners = chainSignupListeners.filter(fn => fn !== callback) }
}

export function getChainSignupsForEvent(eventId) {
    return CHAIN_SIGNUPS.filter(s => s.event_id === eventId)
}

export function signUpForChainSlot(eventId, slotKey, member, memberUid) {
    if (!member?.id) return { error: 'No se pudo identificar tu perfil de miembro' }
    if (CHAIN_SIGNUPS.some(s => s.event_id === eventId && s.slot_key === slotKey && s.member_id === member.id)) {
        return { error: 'Ya estás anotado en este turno' }
    }
    const id = `chainsignup-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const signup = {
        event_id: eventId,
        slot_key: slotKey,
        member_id: member.id,
        member_uid: memberUid || null,
        name: member.full_name,
        created_at: new Date().toISOString(),
    }
    CHAIN_SIGNUPS = [...CHAIN_SIGNUPS, { id, ...signup }]
    setDoc(doc(db, 'eventChainSignups', id), signup).catch(err => console.error('No se pudo guardar el turno', err))
    notifyChainSignupListeners()
    return { data: { id, ...signup } }
}

export function cancelChainSlotSignup(eventId, slotKey, memberId) {
    const signup = CHAIN_SIGNUPS.find(s => s.event_id === eventId && s.slot_key === slotKey && s.member_id === memberId)
    if (!signup) return false
    CHAIN_SIGNUPS = CHAIN_SIGNUPS.filter(s => s.id !== signup.id)
    deleteDoc(doc(db, 'eventChainSignups', signup.id)).catch(err => console.error('No se pudo quitar el turno', err))
    notifyChainSignupListeners()
    return true
}

// Imagen de un evento permanente (CET / Bibliatón): url + path en Storage
// (el path sirve para borrar el archivo anterior al reemplazarla).
export function setEventPoster(eventId, url, path) {
    const patch = { poster_url: url || null, poster_path: path || null }
    EVENTS = EVENTS.map(e => (e.id === eventId ? { ...e, ...patch } : e))
    updateDoc(doc(db, 'events', eventId), patch).catch(err => console.error('No se pudo guardar la imagen del evento', err))
    notifyEventListeners()
}

// ---- CET (Cielo en la Tierra) ----
// Evento PERMANENTE de adoración pública (un solo documento events/cet que
// nunca se borra) con su propio ciclo: se "activa" para una fecha elegida y
// dura ese día completo. Cada vez que se activa es una nueva edición; las
// personas nuevas que se conectan quedan en cetConnections ("Personas que
// conectaron"), agrupadas por la fecha de su edición, para luego sumarlas a
// la lista de difusión. NO son miembros ni visitantes: solo si después van a
// un servicio entran al proceso de visitantes, y ahí se vinculan solas (ver
// linkCetOnMemberCreated en functions/index.js) y su ficha queda marcada con
// connected_cet.
export const CET_EVENT_ID = 'cet'

function localDateString(date = new Date()) {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
}

export function getCetEvent() {
    return EVENTS.find(e => e.id === CET_EVENT_ID) || null
}

// Crea el evento permanente la primera vez (lo llama quien administra
// eventos al abrir la pantalla). Sin is_active/active_date a propósito: si
// el caché local estuviera desactualizado, el merge no puede pisar una
// activación ya guardada.
export function ensureCetEvent(createdBy, createdByUid) {
    if (!eventsLoaded || getCetEvent()) return
    const base = {
        name: 'CET — Cielo en la Tierra',
        description: 'Adoración pública para levantar el nombre de Dios en nuestra comunidad.',
        event_type: 'cet',
        is_permanent: true,
        start_date: localDateString(),
        days: 1,
        starts_at: '',
        ends_at: '',
        location: '',
        price: 'Gratis',
        poster_url: null,
        created_by: createdBy || null,
        created_by_uid: createdByUid || null,
        created_at: new Date().toISOString(),
    }
    EVENTS = [...EVENTS, { id: CET_EVENT_ID, ...base }]
    setDoc(doc(db, 'events', CET_EVENT_ID), base, { merge: true }).catch(err => console.error('No se pudo crear el evento CET', err))
    notifyEventListeners()
}

// inactive | scheduled (activado para una fecha futura) | today (en curso,
// el día completo) | past (la fecha ya pasó, sigue sin desactivarse).
export function getCetStatus(event) {
    if (!event?.is_active || !event.active_date) return { state: 'inactive', date: null }
    const today = localDateString()
    if (event.active_date > today) return { state: 'scheduled', date: event.active_date }
    if (event.active_date === today) return { state: 'today', date: event.active_date }
    return { state: 'past', date: event.active_date }
}

export function activateCetEvent(date, activatedBy) {
    const event = getCetEvent()
    if (!event || !date) return null
    const patch = { is_active: true, active_date: date, active_set_by: activatedBy || null }
    EVENTS = EVENTS.map(e => (e.id === CET_EVENT_ID ? { ...e, ...patch } : e))
    updateDoc(doc(db, 'events', CET_EVENT_ID), patch).catch(err => console.error('No se pudo activar CET', err))
    notifyEventListeners()
    return { ...event, ...patch }
}

export function deactivateCetEvent(deactivatedBy) {
    const event = getCetEvent()
    if (!event) return null
    const patch = { is_active: false, active_date: null, active_set_by: deactivatedBy || null }
    EVENTS = EVENTS.map(e => (e.id === CET_EVENT_ID ? { ...e, ...patch } : e))
    updateDoc(doc(db, 'events', CET_EVENT_ID), patch).catch(err => console.error('No se pudo desactivar CET', err))
    notifyEventListeners()
    return { ...event, ...patch }
}

// Últimos 8 dígitos del teléfono: así "+56 9 3237 7298" y "932377298" son
// la misma persona. Mismo cálculo que el servidor (functions/index.js).
export function phoneKeyOf(phone) {
    const digits = String(phone || '').replace(/\D/g, '')
    return digits.length >= 8 ? digits.slice(-8) : null
}

let CET_CONNECTIONS = []
let cetConnectionListeners = []
let cetConnectionsSyncStarted = false

function notifyCetConnectionListeners() { cetConnectionListeners.forEach(fn => fn()) }

function startCetConnectionsSync() {
    if (cetConnectionsSyncStarted) return
    cetConnectionsSyncStarted = true
    onSnapshot(collection(db, 'cetConnections'), (snap) => {
        CET_CONNECTIONS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        notifyCetConnectionListeners()
    }, (err) => console.error('Error sincronizando las personas que conectaron en CET', err))
}

export function subscribeCetConnections(callback) {
    cetConnectionListeners.push(callback)
    startCetConnectionsSync()
    return () => { cetConnectionListeners = cetConnectionListeners.filter(fn => fn !== callback) }
}

export function getCetConnections() {
    return [...CET_CONNECTIONS].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

// Si la persona ya es miembro (mismo correo o teléfono) se vincula de una
// vez, sin esperar a que alguien lo haga a mano.
export function findMemberMatchForCet({ email, phone }) {
    const emailKey = (email || '').trim().toLowerCase()
    const phoneKey = phoneKeyOf(phone)
    return MEMBERS.find(m =>
        (emailKey && (m.email || '').trim().toLowerCase() === emailKey) ||
        (phoneKey && phoneKeyOf(m.phone) === phoneKey)
    ) || null
}

export function addCetConnection(data, registeredBy) {
    const editionDate = getCetEvent()?.active_date
    if (!editionDate) return { error: 'Activa el evento CET para registrar personas' }
    if (!data.name?.trim()) return { error: 'El nombre es obligatorio' }

    const email = (data.email || '').trim().toLowerCase()
    const phone = (data.phone || '').trim()
    const duplicate = CET_CONNECTIONS.find(c =>
        c.edition_date === editionDate &&
        ((email && c.email_key === email) || (phoneKeyOf(phone) && c.phone_key === phoneKeyOf(phone)))
    )
    if (duplicate) return { error: `${duplicate.name} ya está registrado en esta edición` }

    const id = `cetconn-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const connection = {
        edition_date: editionDate,
        name: data.name.trim(),
        phone,
        phone_key: phoneKeyOf(phone),
        email,
        email_key: email || null,
        notes: (data.notes || '').trim(),
        added_to_broadcast: false,
        member_id: null,
        linked_at: null,
        registered_by: registeredBy?.name || null,
        registered_by_uid: registeredBy?.uid || null,
        created_at: new Date().toISOString(),
    }
    CET_CONNECTIONS = [...CET_CONNECTIONS, { id, ...connection }]
    setDoc(doc(db, 'cetConnections', id), connection).catch(err => console.error('No se pudo guardar la persona de CET', err))
    notifyCetConnectionListeners()

    const match = findMemberMatchForCet({ email, phone })
    if (match) linkCetConnectionToMember(id, match.id)
    return { data: { id, ...connection } }
}

export function updateCetConnection(id, patch) {
    CET_CONNECTIONS = CET_CONNECTIONS.map(c => (c.id === id ? { ...c, ...patch } : c))
    updateDoc(doc(db, 'cetConnections', id), patch).catch(err => console.error('No se pudo actualizar la persona de CET', err))
    notifyCetConnectionListeners()
}

export function deleteCetConnection(id) {
    CET_CONNECTIONS = CET_CONNECTIONS.filter(c => c.id !== id)
    deleteDoc(doc(db, 'cetConnections', id)).catch(err => console.error('No se pudo borrar la persona de CET', err))
    notifyCetConnectionListeners()
}

// Vincula a quien conectó en CET con su ficha de miembro: la ficha queda
// marcada con connected_cet (y la fecha de la primera vez que conectó).
export function linkCetConnectionToMember(connectionId, memberId) {
    const connection = CET_CONNECTIONS.find(c => c.id === connectionId)
    const member = getMemberById(memberId)
    if (!connection || !member) return false
    updateCetConnection(connectionId, { member_id: memberId, linked_at: new Date().toISOString() })
    const earliest = member.cet_connected_date && member.cet_connected_date < connection.edition_date
        ? member.cet_connected_date
        : connection.edition_date
    patchMember(memberId, { connected_cet: true, cet_connected_date: earliest })
    return true
}

// ---- Bibliatón ----
// Evento permanente (events/bibliaton) con una meta de biblias a donar
// (100 por defecto). Quien administra o es de Bienvenida registra a cada
// hermano —miembro de la app o no— junto con las biblias que donará; el
// contador suma todas las entradas de bibliatonDonations. El total también
// se guarda en el evento (total_bibles, lo mantiene el servidor, ver
// updateBibliatonTotal en functions/index.js) para que cualquiera vea el
// avance aunque no pueda leer la lista de donantes.
export const BIBLIATON_EVENT_ID = 'bibliaton'
export const BIBLIATON_PAYMENT_METHODS = ['efectivo', 'transferencia']
export const BIBLIATON_DEFAULT_GOAL = 100

export function getBibliatonEvent() {
    return EVENTS.find(e => e.id === BIBLIATON_EVENT_ID) || null
}

export function ensureBibliatonEvent(createdBy, createdByUid) {
    if (!eventsLoaded || getBibliatonEvent()) return
    const base = {
        name: 'Bibliatón',
        description: 'Meta: reunir biblias para donar. Cada hermano se anota con las biblias que va a donar.',
        event_type: 'bibliaton',
        is_permanent: true,
        goal_bibles: BIBLIATON_DEFAULT_GOAL,
        start_date: localDateString(),
        days: 1,
        starts_at: '',
        ends_at: '',
        location: '',
        price: 'Gratis',
        poster_url: null,
        created_by: createdBy || null,
        created_by_uid: createdByUid || null,
        created_at: new Date().toISOString(),
    }
    EVENTS = [...EVENTS, { id: BIBLIATON_EVENT_ID, ...base }]
    setDoc(doc(db, 'events', BIBLIATON_EVENT_ID), base, { merge: true }).catch(err => console.error('No se pudo crear el Bibliatón', err))
    notifyEventListeners()
}

// Meta de biblias y fecha (opcional) del evento.
export function updateBibliatonSettings({ goal, eventDate }) {
    const patch = { goal_bibles: Math.max(1, parseInt(goal) || BIBLIATON_DEFAULT_GOAL), event_date: eventDate || null }
    EVENTS = EVENTS.map(e => (e.id === BIBLIATON_EVENT_ID ? { ...e, ...patch } : e))
    updateDoc(doc(db, 'events', BIBLIATON_EVENT_ID), patch).catch(err => console.error('No se pudo actualizar el Bibliatón', err))
    notifyEventListeners()
}

let BIBLIATON_DONATIONS = []
let bibliatonListeners = []
let bibliatonSyncStarted = false

function notifyBibliatonListeners() { bibliatonListeners.forEach(fn => fn()) }

function startBibliatonSync() {
    if (bibliatonSyncStarted) return
    bibliatonSyncStarted = true
    onSnapshot(collection(db, 'bibliatonDonations'), (snap) => {
        BIBLIATON_DONATIONS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        notifyBibliatonListeners()
    }, (err) => console.error('Error sincronizando las donaciones del Bibliatón', err))
}

export function subscribeBibliatonDonations(callback) {
    bibliatonListeners.push(callback)
    startBibliatonSync()
    return () => { bibliatonListeners = bibliatonListeners.filter(fn => fn !== callback) }
}

export function getBibliatonDonations() {
    return [...BIBLIATON_DONATIONS].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export function getBibliatonTotal() {
    return BIBLIATON_DONATIONS.reduce((sum, d) => sum + (Number(d.bibles) || 0), 0)
}

// data: { member_id? (si ya es miembro), name, phone, email, bibles, notes }
export function addBibliatonDonation(data, registeredBy) {
    const bibles = parseInt(data.bibles)
    if (!(bibles >= 1)) return { error: 'Indica cuántas biblias va a donar (mínimo 1)' }

    const member = data.member_id ? getMemberById(data.member_id) : null
    if (data.member_id && !member) return { error: 'No se encontró al miembro' }
    const name = member ? member.full_name : (data.name || '').trim()
    if (!name) return { error: 'El nombre es obligatorio' }
    const phone = member ? (member.phone || '') : (data.phone || '').trim()
    const email = member ? (member.email || '') : (data.email || '').trim().toLowerCase()
    const phoneKey = phoneKeyOf(phone)

    const duplicate = BIBLIATON_DONATIONS.find(d =>
        (member && d.member_id === member.id) || (!member && phoneKey && d.phone_key === phoneKey)
    )
    if (duplicate) return { error: `${duplicate.name} ya está registrado con ${duplicate.bibles} biblia${duplicate.bibles === 1 ? '' : 's'} — edítalo en la lista` }

    const id = `bibliaton-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const donation = {
        event_id: BIBLIATON_EVENT_ID,
        member_id: member ? member.id : null,
        is_member: !!member,
        name,
        phone,
        phone_key: phoneKey,
        email,
        bibles,
        paid: !!data.paid,
        payment_method: data.paid && BIBLIATON_PAYMENT_METHODS.includes(data.payment_method) ? data.payment_method : null,
        notes: (data.notes || '').trim(),
        registered_by: registeredBy?.name || null,
        registered_by_uid: registeredBy?.uid || null,
        created_at: new Date().toISOString(),
    }
    BIBLIATON_DONATIONS = [...BIBLIATON_DONATIONS, { id, ...donation }]
    setDoc(doc(db, 'bibliatonDonations', id), donation).catch(err => console.error('No se pudo guardar la donación', err))
    notifyBibliatonListeners()
    return { data: { id, ...donation } }
}

export function setBibliatonDonationBibles(id, bibles) {
    const value = parseInt(bibles)
    if (!(value >= 1)) return
    BIBLIATON_DONATIONS = BIBLIATON_DONATIONS.map(d => (d.id === id ? { ...d, bibles: value } : d))
    updateDoc(doc(db, 'bibliatonDonations', id), { bibles: value }).catch(err => console.error('No se pudo actualizar la donación', err))
    notifyBibliatonListeners()
}

// Pago y nota de un registro ya existente. Los registros anteriores no traen
// estos campos: se leen como "pendiente", sin forma de pago y con su nota.
// changes: { paid?, payment_method?, notes? }. Si queda pendiente se borra
// la forma de pago (solo tiene sentido cuando ya pagó).
export function updateBibliatonDonation(id, changes) {
    const current = BIBLIATON_DONATIONS.find(d => d.id === id)
    if (!current) return
    const patch = {}
    if ('paid' in changes) {
        patch.paid = !!changes.paid
        if (!patch.paid) patch.payment_method = null
    }
    if ('payment_method' in changes && (patch.paid ?? current.paid)) {
        patch.payment_method = BIBLIATON_PAYMENT_METHODS.includes(changes.payment_method) ? changes.payment_method : null
    }
    if ('notes' in changes) patch.notes = (changes.notes || '').trim()
    if (Object.keys(patch).length === 0) return
    BIBLIATON_DONATIONS = BIBLIATON_DONATIONS.map(d => (d.id === id ? { ...d, ...patch } : d))
    updateDoc(doc(db, 'bibliatonDonations', id), patch).catch(err => console.error('No se pudo actualizar la donación', err))
    notifyBibliatonListeners()
}

export function deleteBibliatonDonation(id) {
    BIBLIATON_DONATIONS = BIBLIATON_DONATIONS.filter(d => d.id !== id)
    deleteDoc(doc(db, 'bibliatonDonations', id)).catch(err => console.error('No se pudo borrar la donación', err))
    notifyBibliatonListeners()
}

// ---- Sesión Anual IML Coelemu 2026 ----
// Evento permanente (events/sesion-anual-2026) que reúne la Revista
// Compilatoria 2026. El PDF vive en public/ (se sirve sin iniciar sesión) y el
// QR de la tarjeta apunta siempre a este mismo enlace: para actualizar la
// revista basta reemplazar el archivo, el QR impreso sigue sirviendo.
export const SESION_ANUAL_EVENT_ID = 'sesion-anual-2026'
export const SESION_ANUAL_REVISTA_URL = 'https://unrefugioapp.vercel.app/revista-compilatoria-2026.pdf'

export function getSesionAnualEvent() {
    return EVENTS.find(e => e.id === SESION_ANUAL_EVENT_ID) || null
}

export function ensureSesionAnualEvent(createdBy, createdByUid) {
    if (!eventsLoaded || getSesionAnualEvent()) return
    const base = {
        name: 'Sesión Anual IML Coelemu 2026',
        description: 'Aquí está la Revista Compilatoria 2026 con los informes de la Sesión Anual. Ábrela o escanea el QR.',
        event_type: 'sesion_anual',
        is_permanent: true,
        start_date: localDateString(),
        days: 1,
        starts_at: '',
        ends_at: '',
        location: '',
        price: 'Gratis',
        poster_url: null,
        created_by: createdBy || null,
        created_by_uid: createdByUid || null,
        created_at: new Date().toISOString(),
    }
    EVENTS = [...EVENTS, { id: SESION_ANUAL_EVENT_ID, ...base }]
    setDoc(doc(db, 'events', SESION_ANUAL_EVENT_ID), base, { merge: true }).catch(err => console.error('No se pudo crear la Sesión Anual', err))
    notifyEventListeners()
}

// ---- Calendario de actividades ----
// Slide compartido donde cualquier líder de ministerio (o el equipo) puede
// agregar una actividad — distinto de "Eventos" (que tiene afiche, cupos,
// pago e inscripción): esto es solo fecha, hora, lugar y una descripción
// corta, pensado para que se vea de un vistazo qué hay agendado cada mes.
let ACTIVITIES = []
let activityListeners = []
let activitiesSyncStarted = false
let activitiesLoaded = false

function notifyActivityListeners() { activityListeners.forEach(fn => fn()) }
export function isActivitiesLoaded() { return activitiesLoaded }

function startActivitiesSync() {
    if (activitiesSyncStarted) return
    activitiesSyncStarted = true
    onSnapshot(collection(db, 'activities'), (snap) => {
        ACTIVITIES = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        activitiesLoaded = true
        notifyActivityListeners()
    }, (err) => { console.error('Error sincronizando el calendario de actividades', err); activitiesLoaded = true; notifyActivityListeners() })
}

export function subscribeActivities(callback) {
    activityListeners.push(callback)
    startActivitiesSync()
    return () => { activityListeners = activityListeners.filter(fn => fn !== callback) }
}

export function getActivities() {
    return [...ACTIVITIES].sort((a, b) => `${a.date}${a.starts_at || ''}`.localeCompare(`${b.date}${b.starts_at || ''}`))
}

export function createActivity(data) {
    const id = `activity-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const activity = {
        title: data.title,
        description: data.description || '',
        date: data.date,
        starts_at: data.starts_at || '',
        ends_at: data.ends_at || '',
        location: data.location || '',
        group_id: data.group_id || null,
        created_by: data.created_by || null,
        created_by_uid: data.created_by_uid || null,
        created_at: new Date().toISOString(),
    }
    ACTIVITIES = [...ACTIVITIES, { id, ...activity }]
    setDoc(doc(db, 'activities', id), activity).catch(err => console.error('No se pudo guardar la actividad', err))
    notifyActivityListeners()
    return { id, ...activity }
}

export function updateActivity(id, data) {
    const idx = ACTIVITIES.findIndex(a => a.id === id)
    if (idx === -1) return null
    const updated = { ...ACTIVITIES[idx], ...data }
    ACTIVITIES = ACTIVITIES.map((a, i) => (i === idx ? updated : a))
    const { id: _id, ...rest } = updated
    updateDoc(doc(db, 'activities', id), rest).catch(err => console.error('No se pudo actualizar la actividad', err))
    notifyActivityListeners()
    return updated
}

export function deleteActivity(id) {
    ACTIVITIES = ACTIVITIES.filter(a => a.id !== id)
    deleteDoc(doc(db, 'activities', id)).catch(err => console.error('No se pudo eliminar la actividad', err))
    notifyActivityListeners()
}

// ---- Anuncios (Presentación en vivo) ----
// Anuncios de eventos recurrentes de la iglesia (jueves, escuela del
// discípulo, jóvenes, etc.) que se proyectan a pantalla completa junto con
// Bienvenida/Oración/Gratitud. Cada uno puede tener una foto o video de
// fondo (subido a Firebase Storage desde PresentationPage.jsx, que guarda
// aquí la URL de descarga y la ruta en Storage para poder borrarlo después).
let ANNOUNCEMENTS = []

const DEFAULT_ANNOUNCEMENTS = [
    { title: 'Servicio del Jueves', subtitle: '20:00 hrs' },
    { title: 'Escuela del Discípulo', subtitle: 'Viernes · 20:00 hrs' },
    { title: 'Jóvenes', subtitle: 'Sábado · 20:00 hrs' },
    { title: 'Buena Tierra', subtitle: 'Domingo · 11:30 hrs' },
    { title: 'Culto Principal', subtitle: 'Domingo · 18:00 hrs' },
]

function announcementDocRef(id) { return doc(db, 'announcements', id) }

export function getAnnouncements() { return [...ANNOUNCEMENTS].sort((a, b) => a.order - b.order) }

export function createAnnouncement({ title, subtitle, background_type, background_url, background_path }) {
    const id = `ann-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const order = ANNOUNCEMENTS.length > 0 ? Math.max(...ANNOUNCEMENTS.map(a => a.order)) + 1 : 0
    const announcement = {
        id, title, subtitle: subtitle || '',
        background_type: background_type || null,
        background_url: background_url || null,
        background_path: background_path || null,
        order,
        created_at: new Date().toISOString(),
    }
    ANNOUNCEMENTS = [...ANNOUNCEMENTS, announcement]
    const { id: _id, ...rest } = announcement
    setDoc(announcementDocRef(id), rest).catch(err => console.error('No se pudo guardar el anuncio', err))
    notifyAnnouncementListeners()
    return announcement
}

export function deleteAnnouncement(id) {
    ANNOUNCEMENTS = ANNOUNCEMENTS.filter(a => a.id !== id)
    deleteDoc(announcementDocRef(id)).catch(err => console.error('No se pudo eliminar el anuncio', err))
    notifyAnnouncementListeners()
}

let announcementListeners = []
let announcementsSyncStarted = false
let announcementsLoaded = false

function notifyAnnouncementListeners() { announcementListeners.forEach(fn => fn()) }

export function isAnnouncementsLoaded() { return announcementsLoaded }

function startAnnouncementsSync() {
    if (announcementsSyncStarted) return
    announcementsSyncStarted = true
    onSnapshot(collection(db, 'announcements'), async (snap) => {
        if (snap.empty && !announcementsLoaded) {
            try {
                const batch = writeBatch(db)
                DEFAULT_ANNOUNCEMENTS.forEach((a, i) => {
                    const id = `ann-default-${i + 1}`
                    batch.set(doc(db, 'announcements', id), {
                        title: a.title, subtitle: a.subtitle, background_type: null,
                        background_url: null, background_path: null, order: i,
                        created_at: new Date().toISOString(),
                    })
                })
                await batch.commit()
            } catch (e) { console.error('No se pudieron sembrar los anuncios iniciales', e) }
            return
        }
        ANNOUNCEMENTS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        announcementsLoaded = true
        notifyAnnouncementListeners()
    }, (err) => { console.error('Error sincronizando anuncios', err); announcementsLoaded = true; notifyAnnouncementListeners() })
}

export function subscribeAnnouncements(callback) {
    announcementListeners.push(callback)
    startAnnouncementsSync()
    return () => { announcementListeners = announcementListeners.filter(fn => fn !== callback) }
}

// ---- Finanzas (Tesorero): ofrendas y diezmos ----
// Colecciones confidenciales — las reglas de seguridad de Firestore las
// restringen exclusivamente al rol "tesorero" (ni el administrador puede
// leerlas). Por eso NO se sincronizan como parte de startCoreDataSync()
// (que corre para cualquier usuario autenticado): la sincronización solo
// arranca cuando la propia página de Finanzas la pide (ver
// subscribeFinanceData), evitando errores de permiso para el resto de roles.
let OFFERINGS = []
let TITHES = []

const FINANCE_WINDOW_HOURS = 48
const FINANCE_WEEKDAY_BY_TYPE = { sunday: 0, thursday: 4 }

function mostRecentServiceDate(weekday, referenceDate = new Date()) {
    const d = new Date(referenceDate)
    d.setHours(0, 0, 0, 0)
    const diff = (d.getDay() - weekday + 7) % 7
    d.setDate(d.getDate() - diff)
    return d
}

function financeWindowFor(serviceType, serviceDate) {
    const closesAt = new Date(serviceDate.getTime() + FINANCE_WINDOW_HOURS * 60 * 60 * 1000)
    return {
        service_type: serviceType,
        service_date: serviceDate.toISOString().split('T')[0],
        closes_at: closesAt.toISOString(),
        is_active: new Date() < closesAt,
    }
}

// Ventanas de registro actualmente abiertas (dentro de las 48 hrs desde la
// fecha del servicio). Puede haber 0, 1 o 2 (domingo y jueves a la vez).
export function getActiveFinanceWindows() {
    return Object.entries(FINANCE_WEEKDAY_BY_TYPE)
        .map(([serviceType, weekday]) => financeWindowFor(serviceType, mostRecentServiceDate(weekday)))
        .filter(w => w.is_active)
}

// Últimas `countPerType` ventanas (activas + historial reciente) de cada
// tipo de servicio, para que el tesorero pueda revisar/completar registros
// recientes aunque la ventana de 48 hrs ya haya cerrado.
export function getRecentFinanceWindows(countPerType = 6) {
    const windows = []
    Object.entries(FINANCE_WEEKDAY_BY_TYPE).forEach(([serviceType, weekday]) => {
        let serviceDate = mostRecentServiceDate(weekday)
        for (let i = 0; i < countPerType; i++) {
            windows.push(financeWindowFor(serviceType, serviceDate))
            serviceDate = new Date(serviceDate)
            serviceDate.setDate(serviceDate.getDate() - 7)
        }
    })
    return windows.sort((a, b) => new Date(b.service_date) - new Date(a.service_date))
}

function offeringDocId(serviceType, serviceDate) { return `${serviceType}-${serviceDate}` }
function offeringDocRef(serviceType, serviceDate) { return doc(db, 'offerings', offeringDocId(serviceType, serviceDate)) }
function titheDocRef(id) { return doc(db, 'tithes', id) }

export function getOfferings() { return [...OFFERINGS] }

export function getOffering(serviceType, serviceDate) {
    return OFFERINGS.find(o => o.service_type === serviceType && o.service_date === serviceDate) || null
}

export function upsertOffering(serviceType, serviceDate, amount, notes, userId) {
    const id = offeringDocId(serviceType, serviceDate)
    const existingIndex = OFFERINGS.findIndex(o => o.id === id)
    const record = {
        id,
        service_type: serviceType,
        service_date: serviceDate,
        amount: Number(amount) || 0,
        notes: notes || null,
        registered_by: userId,
        updated_at: new Date().toISOString(),
    }
    OFFERINGS = existingIndex === -1 ? [...OFFERINGS, record] : OFFERINGS.map((o, i) => (i === existingIndex ? record : o))
    const { id: _id, ...rest } = record
    setDoc(offeringDocRef(serviceType, serviceDate), rest).catch(err => console.error('No se pudo guardar la ofrenda', err))
    notifyFinanceListeners()
    return record
}

export function getTithes() { return [...TITHES] }

export function getTithesForServiceDate(serviceType, serviceDate) {
    return TITHES.filter(t => t.service_type === serviceType && t.service_date === serviceDate)
}

export function getTitheForMember(serviceType, serviceDate, memberId) {
    return TITHES.find(t => t.service_type === serviceType && t.service_date === serviceDate && t.member_id === memberId) || null
}

// Marca (o desmarca, si amount es 0/vacío) el diezmo de un miembro para un
// servicio puntual. El tesorero elige quiénes diezmaron y con qué monto.
export function setTitheForMember(serviceType, serviceDate, memberId, amount, userId) {
    const existing = getTitheForMember(serviceType, serviceDate, memberId)
    if (!amount || Number(amount) <= 0) {
        if (existing) removeTithe(existing.id)
        return null
    }
    if (existing) {
        const updated = { ...existing, amount: Number(amount), registered_by: userId, updated_at: new Date().toISOString() }
        TITHES = TITHES.map(t => (t.id === existing.id ? updated : t))
        updateDoc(titheDocRef(existing.id), { amount: updated.amount, registered_by: userId, updated_at: updated.updated_at })
            .catch(err => console.error('No se pudo actualizar el diezmo', err))
        notifyFinanceListeners()
        return updated
    }
    const id = `tithe-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    const record = {
        id,
        service_type: serviceType,
        service_date: serviceDate,
        member_id: memberId,
        amount: Number(amount),
        registered_by: userId,
        created_at: new Date().toISOString(),
    }
    TITHES = [...TITHES, record]
    const { id: _id, ...rest } = record
    setDoc(titheDocRef(id), rest).catch(err => console.error('No se pudo guardar el diezmo', err))
    notifyFinanceListeners()
    return record
}

export function removeTithe(id) {
    TITHES = TITHES.filter(t => t.id !== id)
    deleteDoc(titheDocRef(id)).catch(err => console.error('No se pudo eliminar el diezmo', err))
    notifyFinanceListeners()
}

let financeListeners = []
let financeSyncStarted = false
let financeLoaded = false

function notifyFinanceListeners() { financeListeners.forEach(fn => fn()) }

export function isFinanceDataLoaded() { return financeLoaded }

function startFinanceSync() {
    if (financeSyncStarted) return
    financeSyncStarted = true
    let offeringsLoaded = false
    let tithesLoaded = false
    const checkLoaded = () => {
        if (offeringsLoaded && tithesLoaded) financeLoaded = true
        notifyFinanceListeners()
    }
    onSnapshot(collection(db, 'offerings'), (snap) => {
        OFFERINGS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        offeringsLoaded = true
        checkLoaded()
    }, (err) => { console.error('Error sincronizando ofrendas', err); offeringsLoaded = true; checkLoaded() })
    onSnapshot(collection(db, 'tithes'), (snap) => {
        TITHES = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        tithesLoaded = true
        checkLoaded()
    }, (err) => { console.error('Error sincronizando diezmos', err); tithesLoaded = true; checkLoaded() })
}

// Punto de entrada único para la página de Finanzas: arranca la
// sincronización (solo la primera vez) y registra un callback para
// re-renderizar cuando lleguen datos nuevos. Devuelve una función para
// des-suscribirse al desmontar el componente.
export function subscribeFinanceData(callback) {
    financeListeners.push(callback)
    startFinanceSync()
    return () => { financeListeners = financeListeners.filter(fn => fn !== callback) }
}

// ---- Persistencia en localStorage ----
// Guarda y restaura todas las "tablas" en memoria para que los datos
// sobrevivan a recargas de página y sean consistentes entre pestañas.

const STORAGE_KEY = 'churchattend_mock_db_v1'

// Nota: MEMBERS y USERS ya NO se guardan aquí — viven en Firestore (ver
// más abajo "Sincronización con Firestore"), compartidos entre todos los
// dispositivos. El resto de las "tablas" sigue en memoria + localStorage.
// MEMBER_PROFILES, GROUP_NOTICES, SERVICES y ATTENDANCES ya NO se guardan
// aquí — viven en Firestore (ver más abajo). REFUGIOS/REFUGIO_ENROLLMENTS
// tampoco — además, ya no son arrays fijos (se reasignan al sincronizar),
// así que este mecanismo de mutar-en-el-lugar ni siquiera los alcanzaría.
// GROUP_MESSAGES (chat) sigue pendiente de migración.
const COLLECTIONS = {
    SYSTEM_SETTINGS,
    ESCUELA_CLASSES, ESCUELA_ATTENDANCES, ESCUELA_ENROLLMENTS,
    PROFILE_NOTES,
    GROUP_MESSAGES,
    PRAYER_REQUESTS,
    EVENTS, EVENT_REGISTRATIONS,
}

function restoreFromStorage() {
    let saved
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (!raw) return
        saved = JSON.parse(raw)
    } catch (e) {
        console.error('No se pudo leer los datos guardados', e)
        return
    }
    for (const key of Object.keys(COLLECTIONS)) {
        if (!(key in saved)) continue
        const target = COLLECTIONS[key]
        const source = saved[key]
        if (Array.isArray(target)) {
            target.length = 0
            target.push(...source)
        } else if (target && typeof target === 'object') {
            Object.keys(target).forEach(k => delete target[k])
            Object.assign(target, source)
        }
    }
}

function saveToStorage() {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(COLLECTIONS))
    } catch (e) {
        console.error('No se pudo guardar los datos', e)
    }
}

restoreFromStorage()

if (window.__churchattendAutosave) clearInterval(window.__churchattendAutosave)
window.__churchattendAutosave = setInterval(saveToStorage, 1200)
window.addEventListener('beforeunload', saveToStorage)
document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveToStorage()
})

// ---- Sincronización con Firestore (Miembros y Usuarios) ----
// MEMBERS y USERS se mantienen en tiempo real con Firestore, filtrados por
// la iglesia de la sesión actual (ver setCurrentChurchId/CURRENT_CHURCH_ID
// más arriba) — así el navegador de una iglesia nunca baja datos de otra.
// Las reglas de seguridad exigen un usuario autenticado, así que la
// suscripción se inicia recién cuando AuthContext confirma el login y ya
// resolvió a qué iglesia pertenece (startCoreDataSync), no al cargar el
// módulo.

let resolveCoreDataReady
export const coreDataReadyPromise = new Promise((resolve) => { resolveCoreDataReady = resolve })
let membersFirstLoad = true
let usersFirstLoad = true
let profilesFirstLoad = true
let profileNotesFirstLoad = true
let prayerRequestsFirstLoad = true
let servicesFirstLoad = true
let attendancesFirstLoad = true
let coreSyncStarted = false

function checkCoreDataReady() {
    if (!membersFirstLoad && !usersFirstLoad && !profilesFirstLoad && !servicesFirstLoad && !attendancesFirstLoad) resolveCoreDataReady()
}

export function startCoreDataSync(churchId) {
    if (coreSyncStarted) return
    coreSyncStarted = true
    setCurrentChurchId(churchId)
    const cid = CURRENT_CHURCH_ID

    onSnapshot(query(collection(db, 'members'), where('church_id', '==', cid)), (snap) => {
        MEMBERS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        membersFirstLoad = false
        checkCoreDataReady()
    }, (err) => {
        console.error('Error sincronizando miembros', err)
        membersFirstLoad = false
        checkCoreDataReady()
    })

    onSnapshot(query(collection(db, 'users'), where('church_id', '==', cid)), (snap) => {
        USERS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        usersFirstLoad = false
        checkCoreDataReady()
    }, (err) => {
        console.error('Error sincronizando usuarios', err)
        usersFirstLoad = false
        checkCoreDataReady()
    })

    onSnapshot(query(collection(db, 'memberProfiles'), where('church_id', '==', cid)), (snap) => {
        const next = {}
        snap.forEach(d => { next[d.id] = d.data() })
        MEMBER_PROFILES = next
        profilesFirstLoad = false
        checkCoreDataReady()
    }, (err) => {
        console.error('Error sincronizando hojas de vida', err)
        profilesFirstLoad = false
        checkCoreDataReady()
    })

    // No bloquea checkCoreDataReady: son notas de staff sobre un miembro,
    // secundarias frente a los datos que el resto de la app necesita para
    // arrancar.
    onSnapshot(query(collection(db, 'profileNotes'), where('church_id', '==', cid)), (snap) => {
        PROFILE_NOTES = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        profileNotesFirstLoad = false
    }, (err) => {
        console.error('Error sincronizando notas de perfil', err)
        profileNotesFirstLoad = false
    })

    // Servicios y asistencias: la colección arranca vacía para una iglesia
    // nueva y se llena con el uso real de ahí en adelante.
    onSnapshot(query(collection(db, 'services'), where('church_id', '==', cid)), (snap) => {
        SERVICES = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        servicesFirstLoad = false
        checkCoreDataReady()
    }, (err) => {
        console.error('Error sincronizando servicios', err)
        servicesFirstLoad = false
        checkCoreDataReady()
    })

    onSnapshot(query(collection(db, 'attendances'), where('church_id', '==', cid)), (snap) => {
        ATTENDANCES = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        attendancesFirstLoad = false
        checkCoreDataReady()
    }, (err) => {
        console.error('Error sincronizando asistencias', err)
        attendancesFirstLoad = false
        checkCoreDataReady()
    })

    // ---- Funciones todavía exclusivas de Refugio (Etapa 1 de multi-iglesia) ----
    // prayerRequests, groupNotices (Mensajes) y Alabanza no tienen church_id
    // todavía — en vez de sincronizarlas para cualquier iglesia (lo que
    // bajaría al navegador datos de Refugio que no le corresponden a nadie
    // más), se restringen a la sesión de Refugio mismo. El resto de la app ya
    // oculta la navegación a estas pantallas para cualquier otra iglesia
    // (ver Sidebar.jsx, refugioOnly) — esto cierra también la sincronización
    // de los datos, no solo el acceso visual.
    if (cid === 'refugio') {
        onSnapshot(collection(db, 'prayerRequests'), (snap) => {
            PRAYER_REQUESTS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            prayerRequestsFirstLoad = false
        }, (err) => {
            console.error('Error sincronizando peticiones de oración', err)
            prayerRequestsFirstLoad = false
        })

        onSnapshot(collection(db, 'groupNotices'), (snap) => {
            GROUP_NOTICES = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        }, (err) => {
            console.error('Error sincronizando avisos', err)
        })

        onSnapshot(collection(db, 'alabanzaAssignments'), (snap) => {
            ALABANZA_ASSIGNMENTS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        }, (err) => {
            console.error('Error sincronizando asignaciones de alabanza', err)
        })

        onSnapshot(collection(db, 'alabanzaSongs'), (snap) => {
            ALABANZA_SONGS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        }, (err) => {
            console.error('Error sincronizando repertorio de alabanza', err)
        })

        onSnapshot(collection(db, 'alabanzaSetlists'), (snap) => {
            ALABANZA_SETLISTS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        }, (err) => {
            console.error('Error sincronizando el repertorio de los servicios', err)
        })

        onSnapshot(collection(db, 'refugios'), (snap) => {
            REFUGIOS = snap.docs.map(d => ({ id: d.id, ...d.data() }))
        }, (err) => {
            console.error('Error sincronizando refugios', err)
        })

        onSnapshot(collection(db, 'refugioEnrollments'), (snap) => {
            REFUGIO_ENROLLMENTS = snap.docs.map(d => ({ member_id: d.id, ...d.data() }))
        }, (err) => {
            console.error('Error sincronizando las inscripciones a refugios', err)
        })
    } else {
        prayerRequestsFirstLoad = false
    }
}
