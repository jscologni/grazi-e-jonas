import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Search, SlidersHorizontal, X } from 'lucide-react'
import { doQuem, ehContaEmpresa, ehGastoDoMes, entrouNoMes, gastosDoMes, lancamentosDoMes, umaPorCompra } from '../lib/finance'
import { dayMonth, monthName, monthShort, money, norm, today } from '../lib/format'
import { useStore } from '../lib/store'
import type { CardPayment, Transfer, Tx } from '../lib/types'
import { Adesivo, Cartaz, MesNav } from '../ui'
import { LinhaTx } from './Dinheiro'
import { Lancar } from './Lancar'

type Mov = { id: string; dia: string; valor: number } & ({ tx: Tx } | { pay: CardPayment } | { transf: Transfer })
const deTx = (tx: Tx): Mov => ({ id: tx.id, dia: tx.occurred_on, valor: +tx.amount, tx })
const dePay = (pay: CardPayment): Mov => ({ id: pay.id, dia: pay.paid_on, valor: +pay.amount, pay })
const deTransf = (transf: Transfer): Mov => ({ id: transf.id, dia: transf.occurred_on, valor: +transf.amount, transf })

const MAX_BUSCA = 80
/** conta ou cartão pedido no endereço (#gastos/<id>), ao tocar numa conta em Contas */
const lerOnde = () => location.hash.startsWith('#gastos/') ? location.hash.split('/')[1] : ''

/** Gastos: tudo o que foi lançado, com busca em todos os meses e filtro por pessoa, conta e categoria */
export function Gastos({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const s = useStore()
  const [quem, setQuem] = useState('todos')
  const [onde, setOnde] = useState(lerOnde)
  const [tipo, setTipo] = useState<'entrou' | 'saiu' | null>(null)
  const [categoria, setCategoria] = useState<string | null>(null)
  const [porCategoria, setPorCategoria] = useState(false)
  const [busca, setBusca] = useState('')
  const [painel, setPainel] = useState<'busca' | 'filtros' | null>(null)
  const [aberto, setAberto] = useState<Tx | null>(null)
  const q = norm(busca)
  const ym = month.slice(0, 7)

  useEffect(() => {
    const h = () => { if (lerOnde()) { setOnde(lerOnde()); setQuem('todos') } }
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])

  const d = useMemo(() => {
    const v = quem === 'todos' ? { accounts: s.accounts, cards: s.cards, txs: s.txs, pays: s.cardPays } : doQuem(quem, s)
    const contas = new Set(v.accounts.map(a => a.id))
    return {
      accounts: v.accounts.filter(a => !a.archived), cards: v.cards.filter(k => !k.archived),
      txs: v.txs.filter(t => !onde || t.account_id === onde || t.card_id === onde),
      pays: v.pays.filter(p => !onde || p.account_id === onde || p.card_id === onde),
      transf: s.transfers.filter(t => onde ? t.from_account === onde || t.to_account === onde : contas.has(t.from_account) || contas.has(t.to_account)),
    }
  }, [quem, onde, s.accounts, s.cards, s.txs, s.cardPays, s.transfers]) // eslint-disable-line react-hooks/exhaustive-deps
  const cartao = s.cards.find(k => k.id === onde)
  const temPJ = s.accounts.some(a => !a.archived && ehContaEmpresa(a.name))

  const cat = (id: string | null) => s.categories.find(k => k.id === id)
  const nomeCat = (id: string | null) => `${cat(id)?.emoji ?? '📦'} ${cat(id)?.name ?? 'Sem categoria'}`
  const conta = (id: string | null) => s.accounts.find(a => a.id === id)?.name ?? ''

  const lista = useMemo<Mov[]>(() => {
    if (q) {
      const texto = (m: Mov) => 'tx' in m
        ? `${m.tx.description} ${cat(m.tx.category_id)?.name ?? ''} ${s.cards.find(k => k.id === m.tx.card_id)?.name ?? ''} ${conta(m.tx.account_id)} ${s.memberName(m.tx.member_id)}`
        : 'pay' in m ? `fatura ${s.cards.find(k => k.id === m.pay.card_id)?.name ?? ''} ${conta(m.pay.account_id)}`
          : `transferencia ${conta(m.transf.from_account)} ${conta(m.transf.to_account)}`
      return [...umaPorCompra(d.txs).map(deTx), ...d.pays.map(dePay), ...d.transf.map(deTransf)]
        .filter(m => norm(`${texto(m)} ${money(m.valor)} ${m.valor}`).includes(q))
    }
    if (categoria) return d.txs.filter(t => ehGastoDoMes(t, month) && (t.category_id ?? '-') === categoria).map(deTx)
    if (tipo === 'saiu') return d.txs.filter(t => ehGastoDoMes(t, month)).map(deTx)
    if (tipo === 'entrou') return d.txs.filter(t => t.kind === 'in' && t.occurred_on.startsWith(ym)).map(deTx)
    // com um cartão escolhido, o mês é o da fatura (igual à do banco)
    if (cartao) return [...d.txs.filter(t => t.month === month).map(deTx), ...d.pays.filter(p => p.month === month).map(dePay)]
    return [
      ...lancamentosDoMes(month, d.txs).map(deTx),
      ...d.pays.filter(p => p.paid_on.startsWith(ym)).map(dePay),
      ...d.transf.filter(t => t.occurred_on.startsWith(ym)).map(deTransf),
    ]
  }, [q, categoria, tipo, cartao, d, month, ym, s.categories, s.cards, s.accounts]) // eslint-disable-line react-hooks/exhaustive-deps

  // parcelas e compras de meses anteriores que caíram na fatura deste mês ficam juntas, no fim
  const porDia = useMemo(() => {
    const m = new Map<string, Mov[]>()
    for (const i of [...lista].sort((a, b) => b.dia.localeCompare(a.dia)).slice(0, q ? MAX_BUSCA : undefined)) {
      const dia = !q && !cartao && i.dia < month ? 'antes' : i.dia
      m.set(dia, [...(m.get(dia) ?? []), i])
    }
    return [...m.entries()]
  }, [lista, q, cartao, month])

  const categorias = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of d.txs) if (ehGastoDoMes(t, month)) m.set(t.category_id ?? '-', (m.get(t.category_id ?? '-') ?? 0) + +t.amount)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [d.txs, month])
  const saiu = gastosDoMes(month, d.txs).total
  const entrou = entrouNoMes(month, d.txs)
  // o número grande acompanha o filtro
  const total = categoria ? lista.reduce((a, m) => a + m.valor, 0) : tipo === 'entrou' ? entrou : saiu
  const nomeDia = (dia: string) => dia === 'antes' ? `Comprado antes, na fatura de ${monthName(month)}`
    : dia === today() ? 'Hoje' : dia.slice(0, 4) === today().slice(0, 4) ? dayMonth(dia) : `${dayMonth(dia)} ${dia.slice(0, 4)}`

  const nomeQuem = quem === 'pj' ? 'PJ' : s.memberName(quem)
  const filtros = [
    quem !== 'todos' && nomeQuem, onde && (cartao?.name ?? conta(onde)),
    tipo && (tipo === 'saiu' ? 'só o que saiu' : 'só o que entrou'), categoria && nomeCat(categoria),
  ].filter(Boolean).join(' · ')
  const limpar = () => { setQuem('todos'); setOnde(''); setTipo(null); setCategoria(null) }
  const abrir = (p: 'busca' | 'filtros') => { setPainel(a => a === p ? null : p); setBusca('') }
  const escolherQuem = (v: string) => { setQuem(v); setOnde(''); setCategoria(null) }
  const verCategorias = porCategoria && !categoria && !q

  return (
    <div className="page">
      <div className="topo" style={{ alignItems: 'center', marginBottom: 0 }}>
        {q ? <h1 className="titulo">Busca</h1> : <MesNav titulo month={month} onChange={setMonth} />}
        <div style={{ display: 'flex', marginRight: -10 }}>
          <button type="button" className="icone" aria-expanded={painel === 'busca'} onClick={() => abrir('busca')} aria-label="Buscar"><Search size={22} /></button>
          <button type="button" className={`icone ${filtros ? 'ativo' : ''}`} aria-expanded={painel === 'filtros'} onClick={() => abrir('filtros')} aria-label="Filtrar"><SlidersHorizontal size={22} /></button>
        </div>
      </div>

      {painel === 'busca' && (
        <input className="entrada" type="search" autoFocus value={busca} onChange={e => setBusca(e.target.value)} enterKeyHint="search" style={{ marginTop: 8 }}
          placeholder="Nome ou valor, em todos os meses" aria-label="Buscar lançamentos em todos os meses" />
      )}
      {painel === 'filtros' && (
        <div className="filtros">
          <div className="chips" role="group" aria-label="De quem ver">
            <button type="button" className="chip" aria-pressed={quem === 'todos'} onClick={() => escolherQuem('todos')}>Todos</button>
            {s.members.map(m => <button key={m.user_id} type="button" className="chip" aria-pressed={quem === m.user_id} onClick={() => escolherQuem(m.user_id)}>{m.name}</button>)}
            {temPJ && <button type="button" className="chip" aria-pressed={quem === 'pj'} onClick={() => escolherQuem('pj')}>PJ</button>}
          </div>
          <select className="entrada" style={{ background: 'var(--papel)' }} value={onde} onChange={e => { setOnde(e.target.value); setCategoria(null); setTipo(null) }} aria-label="Conta ou cartão">
            <option value="">Todas as contas e cartões</option>
            <optgroup label="Contas">{d.accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>
            <optgroup label="Cartões">{d.cards.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}</optgroup>
          </select>
          {!cartao && (
            <div className="chips" role="group" aria-label="Entradas ou saídas">
              {([[null, 'Tudo'], ['saiu', 'Saiu'], ['entrou', 'Entrou']] as const).map(([id, nome]) => (
                <button key={nome} type="button" className="chip" aria-pressed={tipo === id} onClick={() => { setTipo(id); setCategoria(null); setPorCategoria(false) }}>{nome}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {filtros && (
        <button type="button" className="acao" style={{ display: 'flex', alignItems: 'center', gap: 6, textAlign: 'left' }} onClick={limpar} aria-label={`Tirar os filtros: ${filtros}`}>{filtros} <X size={16} /></button>
      )}

      {!q && (
        <div className="heroi" style={filtros ? { marginTop: 4 } : undefined}>
          <span className="leve">{categoria ? `Gasto em ${cat(categoria)?.name ?? 'Sem categoria'}` : tipo === 'entrou' ? 'Entrou' : cartao ? `Fatura de ${monthName(month)}` : onde ? 'Saiu desta conta' : quem === 'todos' ? 'Vocês gastaram' : `${nomeQuem} gastou`}</span>
          <div className="cabe"><Cartaz value={total} size="g" /></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span className="sub" style={{ lineHeight: '28px' }}>{cartao || categoria ? '' : tipo === 'entrou' ? `Saiu ${money(saiu)}` : `Entrou ${money(entrou)}`}</span>
            {categorias.length > 0 && <button type="button" className="acao" onClick={() => { setPorCategoria(!verCategorias); setCategoria(null); setTipo(null) }}>{verCategorias ? 'Ver a lista' : 'Por categoria'}</button>}
          </div>
        </div>
      )}

      {q && lista.length > 0 && (
        <p className="pequeno leve" style={{ margin: '12px 4px' }} role="status">
          {lista.length === 1 ? '1 lançamento encontrado' : `${lista.length} lançamentos encontrados`}{lista.length > MAX_BUSCA ? `, mostrando os ${MAX_BUSCA} mais recentes` : ''}
        </p>
      )}

      {verCategorias ? (
        categorias.length ? (
          <div>
            {categorias.map(([id, v]) => (
              <button key={id} type="button" onClick={() => setCategoria(id)} className="linha-categoria-filtro">
                <div className="linha-cat-topo">
                  <span className="linha-cat-nome">{nomeCat(id)}</span>
                  <span className="num linha-cat-valor">{money(v)} <span className="leve pequeno">{Math.round((v / saiu) * 100)}% ›</span></span>
                </div>
                <div className="linha-cat-barra" aria-hidden><div style={{ height: '100%', width: `${(v / categorias[0][1]) * 100}%`, background: 'var(--abobora)' }} /></div>
              </button>
            ))}
          </div>
        ) : <div className="vazio"><span className="emoji">🪙</span>Nenhum gasto em {monthName(month)}.</div>
      ) : porDia.length === 0 ? (
        <div className="vazio">
          <span className="emoji">{q ? '🔍' : '🪙'}</span>
          {q ? <>Nada encontrado com “{busca}”{quem !== 'todos' || onde ? ' neste filtro' : ''}.</> : <>Nada lançado aqui em {monthName(month)}.</>}
        </div>
      ) : porDia.map(([dia, itens]) => (
        <section key={dia} style={{ marginBottom: 14 }}>
          <h2 className="dia">{nomeDia(dia)}</h2>
          <div className="folha-lista">
            {itens.map(m => 'tx' in m
              ? <LinhaTx key={m.id} t={m.tx} onClick={() => setAberto(m.tx)} />
              : 'pay' in m
                ? <LinhaMov key={m.id} emoji="💳" nome={`Pagou fatura ${s.cards.find(k => k.id === m.pay.card_id)?.name ?? ''}`} valor={m.valor} fruit={s.member(m.pay.member_id)?.fruit}
                    info={[conta(m.pay.account_id), `fatura ${monthShort(m.pay.month)}`].filter(Boolean).join(' · ')} />
                : <LinhaMov key={m.id} nome={`${conta(m.transf.from_account)} → ${conta(m.transf.to_account)}`} info="Transferência entre contas" valor={m.valor} fruit={s.member(m.transf.member_id)?.fruit} />)}
          </div>
        </section>
      ))}
      <Lancar open={!!aberto} tx={aberto} onClose={() => setAberto(null)} />
    </div>
  )
}

/** Fatura paga ou transferência: só troca o dinheiro de lugar, por isso o valor não vai em vermelho */
function LinhaMov({ emoji, nome, info, valor, fruit }: { emoji?: string; nome: string; info: string; valor: number; fruit?: string }) {
  return (
    <div className="linha">
      <span style={{ fontSize: 24, width: 30, display: 'grid', placeItems: 'center' }} aria-hidden>{emoji ?? <ArrowLeftRight size={20} />}</span>
      <div className="meio"><div className="nome">{nome}</div><div className="info">{info}</div></div>
      {fruit && <Adesivo fruit={fruit} size={22} />}
      <span className="valor leve">{money(valor)}</span>
    </div>
  )
}
