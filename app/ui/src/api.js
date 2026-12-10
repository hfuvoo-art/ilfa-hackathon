import { useQuery } from '@tanstack/react-query'

export async function api(path, { params, body, signal } = {}) {
  const query = new URLSearchParams(Object.entries(params || {}).filter(([, value]) => value != null && value !== ''))
  const multipart = body instanceof FormData
  const response = await fetch('/api' + path + (query.size ? '?' + query : ''), {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined || multipart ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined || multipart ? body : JSON.stringify(body),
    cache: 'no-store',
    signal,
  }).catch((error) => {
    if (error.name === 'AbortError') throw error
    throw new Error('Связь с сервером прервалась. Проверьте подключение и повторите попытку.')
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('ilfa:session-expired'))
    const detail = data?.detail
    throw new Error(typeof detail === 'string' ? detail : Array.isArray(detail)
      ? detail.map(({ msg }) => msg).join('. ')
      : 'Сервер не смог обработать запрос (' + response.status + '). Повторите попытку.')
  }
  if (data == null) throw new Error('Сервер вернул ответ в неизвестном формате.')
  return data
}

export function useApi(path, params, options) {
  return useQuery({
    queryKey: [path, params],
    queryFn: ({ signal }) => api(path, { params, signal }),
    ...options,
  })
}

export function latestContacts(contacts) {
  const ordered = [...contacts].sort((a, b) =>
    b.created_at.localeCompare(a.created_at) || (b.contact_id ?? 0) - (a.contact_id ?? 0))
  const latest = new Map()
  for (const contact of ordered) {
    if (!latest.has(contact.patient_id)) latest.set(contact.patient_id, contact)
  }
  return [...latest.values()]
}
