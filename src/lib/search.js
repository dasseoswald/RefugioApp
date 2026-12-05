// Búsqueda de personas por nombre (o correo) que solo mira las letras: da lo
// mismo escribir con o sin acento, en mayúscula o minúscula. "jose pena"
// encuentra a "José Peña".
export function normalizeText(text) {
    return String(text || '')
        .normalize('NFKD')                 // separa la letra de su acento
        .replace(/[̀-ͯ]/g, '')   // quita los acentos
        .toLowerCase()
        .replace(/['’`.]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')       // signos y espacios de más
        .trim()
}

// Cada palabra buscada debe aparecer en alguno de los campos, en cualquier
// orden: "juan perez" encuentra a "Juan Carlos Pérez". Sin texto, todo calza.
export function matchesSearch(query, ...fields) {
    const words = normalizeText(query).split(' ').filter(Boolean)
    const haystack = fields.map(normalizeText).join(' ')
    return words.every(word => haystack.includes(word))
}
