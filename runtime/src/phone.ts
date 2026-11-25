// Phone-side page inside the Even Realities app: status and debug details.

const statusEl = document.getElementById('status')!
const detailEl = document.getElementById('detail')!

export function setStatus(text: string, error = false) {
  statusEl.textContent = text
  statusEl.classList.toggle('error', error)
  ;(error ? console.error : console.log)(`[status] ${text}`)
}

export function setDetail(value: unknown) {
  detailEl.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}
