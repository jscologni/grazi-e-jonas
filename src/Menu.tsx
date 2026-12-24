import type { ReactNode } from 'react'

export type Aba = 'inicio' | 'gastos' | 'contas' | 'lista'

const Ico = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
)

export const ABAS: { id: Aba; nome: string; ico: ReactNode }[] = [
  { id: 'inicio', nome: 'Início', ico: <Ico><path d="M4 11.2 12 4l8 7.2V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" /></Ico> },
  { id: 'gastos', nome: 'Gastos', ico: <Ico><path d="M6 3.8h12v16.4l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z" /><path d="M9 8.5h6M9 12.5h6" /></Ico> },
  { id: 'contas', nome: 'Contas', ico: <Ico><circle cx="12" cy="12" r="8.2" /><path d="M14.6 9.4c-.5-.9-1.5-1.4-2.6-1.4-1.5 0-2.6.8-2.6 2s1.1 1.7 2.6 2 2.6.8 2.6 2-1.1 2-2.6 2c-1.1 0-2.1-.5-2.6-1.4M12 6.4V8m0 8v1.6" /></Ico> },
  { id: 'lista', nome: 'Feira', ico: <Ico><path d="M5.5 8h13l-1.1 11.1a1 1 0 0 1-1 .9H7.6a1 1 0 0 1-1-.9z" /><path d="M9 10V6.8a3 3 0 0 1 6 0V10" /></Ico> },
]

/** Menu de baixo, com o + de lançar no meio */
export function Menu({ aba, ir, contador, lancar }: { aba: Aba; ir: (a: Aba) => void; contador: number; lancar: () => void }) {
  const botao = (a: typeof ABAS[number]) => (
    <button key={a.id} aria-current={aba === a.id ? 'page' : undefined} onClick={() => ir(a.id)}>
      <span className="ico" {...(a.id === 'lista' ? { 'data-sacola': true } : {})}>{a.ico}</span>
      <span>{a.nome}</span>
      {a.id === 'lista' && contador > 0 && <span className="contador" aria-label={`${contador} na lista`}>{contador}</span>}
    </button>
  )
  return (
    <nav className="barra" aria-label="Seções">
      {ABAS.slice(0, 2).map(botao)}
      <button className="lancar" onClick={lancar} aria-label="Lançar gasto ou entrada"><span><Ico><path d="M12 5v14M5 12h14" /></Ico></span></button>
      {ABAS.slice(2).map(botao)}
    </nav>
  )
}
