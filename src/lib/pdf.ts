// Tira o texto de um PDF de extrato, linha por linha. Carregado só quando alguém escolhe um PDF.
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

interface Pedaco { x: number; y: number; w: number; s: string }

export async function textoDoPdf(arquivo: File): Promise<string> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise
  const saida: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n)
    const conteudo = await pagina.getTextContent()
    const pedacos: Pedaco[] = []
    for (const it of conteudo.items) {
      if ('str' in it && it.str.trim()) pedacos.push({ x: it.transform[4], y: it.transform[5], w: it.width, s: it.str })
    }
    pedacos.sort((a, b) => b.y - a.y || a.x - b.x)
    // junta o que está na mesma altura numa linha só
    const linhas: { y: number; p: Pedaco[] }[] = []
    for (const p of pedacos) {
      const ult = linhas[linhas.length - 1]
      if (ult && Math.abs(ult.y - p.y) <= 3) ult.p.push(p)
      else linhas.push({ y: p.y, p: [p] })
    }
    for (const l of linhas) l.p.sort((a, b) => a.x - b.x)
    const juntar = (ps: Pedaco[]) => ps.reduce((t, p, i) => {
      const ant = ps[i - 1]
      return t + (ant && p.x - (ant.x + ant.w) > 1 ? ' ' : '') + p.s
    }, '')
    // Sicredi quebra descrições longas em 2 linhas com data e valor no meio (altura intermediária)
    const entre = (r: { p: Pedaco[] }, esq: number, dir: number) =>
      r.p[0].x > esq && r.p[r.p.length - 1].x + r.p[r.p.length - 1].w < dir
    const ancora = (r: { p: Pedaco[] }) =>
      r.p.length === 2 && /^\d{2}\/\d{2}(\/\d{2,4})?$/.test(r.p[0].s.trim()) && /\d,\d{2}/.test(r.p[1].s)
    for (let i = 0; i < linhas.length; i++) {
      const a = linhas[i], b = linhas[i + 1], c = linhas[i + 2]
      if (b && c && ancora(b) && a.y - b.y <= 12 && b.y - c.y <= 12) {
        const esq = b.p[0].x + b.p[0].w, dir = b.p[1].x
        if (entre(a, esq, dir) && entre(c, esq, dir)) {
          saida.push(`${b.p[0].s.trim()} ${juntar(a.p)} ${juntar(c.p)} ${b.p[1].s.trim()}`)
          i += 2
          continue
        }
      }
      saida.push(juntar(a.p))
    }
  }
  return saida.join('\n')
}
