import { jsPDF } from 'jspdf'

export function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export type DocumentBranding = {
  schoolName: string
  address?: string
  logo?: string
  principalName?: string
  principalSignature?: string
}

export type PdfDetail = { label: string; value: string }
export type PdfMetric = { label: string; value: string; subtext?: string }
export type PdfTable = {
  headers: string[]
  rows: Array<Array<string | number>>
  columnWidths?: number[]
  aligns?: Array<'left' | 'center' | 'right'>
}

export type BrandedPdfInput = {
  branding: DocumentBranding
  title: string
  subtitle?: string
  eyebrow?: string
  details?: PdfDetail[]
  table?: PdfTable
  metrics?: PdfMetric[]
  highlight?: { label: string; value: string; subtext?: string }
  note?: string
  lines?: string[]
  footer?: string
}

const palette = {
  ink: [25, 31, 48] as const,
  muted: [105, 113, 132] as const,
  border: [224, 228, 237] as const,
  soft: [247, 248, 252] as const,
  accent: [76, 91, 187] as const,
  accentSoft: [239, 242, 255] as const,
  successSoft: [236, 248, 242] as const,
}

async function normalizeImageSource(source: string) {
  if (!source || source.startsWith('data:')) return source
  try {
    const response = await fetch(source, { mode: 'cors' })
    if (!response.ok) return ''
    const blob = await response.blob()
    return await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => resolve('')
      reader.readAsDataURL(blob)
    })
  } catch { return '' }
}

function imageFormat(dataUrl: string) {
  const value = dataUrl.toLowerCase()
  if (value.startsWith('data:image/jpeg') || value.startsWith('data:image/jpg')) return 'JPEG'
  if (value.startsWith('data:image/webp')) return 'WEBP'
  return 'PNG'
}

function pdfText(value: unknown) {
  return String(value ?? '').replace(/₹/g, 'Rs. ')
}

function fill(doc: jsPDF, color: readonly [number, number, number]) {
  doc.setFillColor(color[0], color[1], color[2])
}

function stroke(doc: jsPDF, color: readonly [number, number, number]) {
  doc.setDrawColor(color[0], color[1], color[2])
}

function textColor(doc: jsPDF, color: readonly [number, number, number]) {
  doc.setTextColor(color[0], color[1], color[2])
}

export async function brandedPdfBlob(input: BrandedPdfInput) {
  const { branding, title, subtitle, eyebrow, details = [], table, metrics = [], highlight, note, lines = [], footer } = input
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 44
  const contentWidth = pageWidth - margin * 2
  const footerReserve = 62
  const logoSource = branding.logo ? await normalizeImageSource(branding.logo) : ''
  const signatureSource = branding.principalSignature ? await normalizeImageSource(branding.principalSignature) : ''
  let y = 0

  const drawHeader = (compact = false) => {
    fill(doc, palette.accent)
    doc.rect(0, 0, pageWidth, 8, 'F')

    const top = compact ? 28 : 34
    if (logoSource) {
      try {
        doc.addImage(logoSource, imageFormat(logoSource), margin, top, compact ? 38 : 48, compact ? 38 : 48, undefined, 'FAST')
      } catch { /* invalid image is ignored */ }
    } else {
      fill(doc, palette.accentSoft)
      doc.roundedRect(margin, top, compact ? 38 : 48, compact ? 38 : 48, 8, 8, 'F')
      textColor(doc, palette.accent)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(compact ? 15 : 18)
      doc.text((branding.schoolName || 'E').slice(0, 1).toUpperCase(), margin + (compact ? 19 : 24), top + (compact ? 25 : 31), { align: 'center' })
    }

    const logoWidth = compact ? 38 : 48
    const textLeft = margin + logoWidth + 14
    textColor(doc, palette.ink)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(compact ? 14 : 17)
    doc.text(pdfText(branding.schoolName || 'Institution'), textLeft, top + (compact ? 14 : 17))
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    textColor(doc, palette.muted)
    if (branding.address) {
      const addressWidth = pageWidth - textLeft - margin - 145
      const addressLines = doc.splitTextToSize(pdfText(branding.address), Math.max(120, addressWidth)).slice(0, 2)
      doc.text(addressLines, textLeft, top + (compact ? 28 : 33))
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    textColor(doc, palette.accent)
    doc.text('EDUFLOW OFFICIAL DOCUMENT', pageWidth - margin, top + 10, { align: 'right' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    textColor(doc, palette.muted)
    doc.text(new Date().toLocaleDateString('en-IN'), pageWidth - margin, top + 25, { align: 'right' })

    const dividerY = top + (compact ? 49 : 61)
    stroke(doc, palette.border)
    doc.setLineWidth(0.8)
    doc.line(margin, dividerY, pageWidth - margin, dividerY)
    y = dividerY + (compact ? 18 : 24)
  }

  const addPage = () => {
    doc.addPage()
    drawHeader(true)
  }

  const ensureSpace = (needed: number) => {
    if (y + needed <= pageHeight - footerReserve) return
    addPage()
  }

  const drawTitleBlock = () => {
    const blockHeight = subtitle ? 78 : 66
    fill(doc, palette.accentSoft)
    doc.roundedRect(margin, y, contentWidth, blockHeight, 12, 12, 'F')
    const titleLeft = margin + 18
    if (eyebrow) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.5)
      textColor(doc, palette.accent)
      doc.text(pdfText(eyebrow).toUpperCase(), titleLeft, y + 20)
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(18)
    textColor(doc, palette.ink)
    doc.text(pdfText(title), titleLeft, y + (eyebrow ? 42 : 31))
    if (subtitle) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9.2)
      textColor(doc, palette.muted)
      const subtitleLines = doc.splitTextToSize(pdfText(subtitle), contentWidth - 36).slice(0, 2)
      doc.text(subtitleLines, titleLeft, y + (eyebrow ? 60 : 49))
    }
    y += blockHeight + 18
  }

  const drawDetails = () => {
    if (!details.length) return
    const gap = 10
    const colWidth = (contentWidth - gap) / 2
    for (let index = 0; index < details.length; index += 2) {
      const pair = details.slice(index, index + 2)
      const valueLines = pair.map((item) => doc.splitTextToSize(pdfText(item.value), colWidth - 24))
      const height = Math.max(50, ...valueLines.map((value) => 34 + value.length * 11))
      ensureSpace(height + 10)
      pair.forEach((item, pairIndex) => {
        const x = margin + pairIndex * (colWidth + gap)
        fill(doc, palette.soft)
        stroke(doc, palette.border)
        doc.roundedRect(x, y, colWidth, height, 8, 8, 'FD')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7.2)
        textColor(doc, palette.muted)
        doc.text(pdfText(item.label).toUpperCase(), x + 12, y + 16)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(10.4)
        textColor(doc, palette.ink)
        doc.text(doc.splitTextToSize(pdfText(item.value), colWidth - 24), x + 12, y + 33)
      })
      y += height + 10
    }
    y += 4
  }

  const drawTableHeader = (headers: string[], widths: number[], aligns: Array<'left' | 'center' | 'right'>) => {
    const headerHeight = 28
    fill(doc, palette.accent)
    doc.roundedRect(margin, y, contentWidth, headerHeight, 6, 6, 'F')
    let x = margin
    headers.forEach((header, index) => {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.6)
      doc.setTextColor(255, 255, 255)
      const align = aligns[index] || 'left'
      const pad = 10
      const textX = align === 'right' ? x + widths[index] - pad : align === 'center' ? x + widths[index] / 2 : x + pad
      doc.text(pdfText(header).toUpperCase(), textX, y + 18, { align })
      x += widths[index]
    })
    y += headerHeight
  }

  const drawTable = () => {
    if (!table || !table.headers.length) return
    ensureSpace(60)
    const rawWidths = table.columnWidths?.length === table.headers.length ? table.columnWidths : table.headers.map(() => 1)
    const widthTotal = rawWidths.reduce((sum, value) => sum + Number(value || 0), 0) || table.headers.length
    const widths = rawWidths.map((value) => (Number(value || 0) / widthTotal) * contentWidth)
    const aligns = table.headers.map((_, index) => table.aligns?.[index] || 'left')
    drawTableHeader(table.headers, widths, aligns)

    table.rows.forEach((row, rowIndex) => {
      const wrapped = row.map((cell, index) => doc.splitTextToSize(pdfText(cell), Math.max(24, widths[index] - 18)))
      const rowHeight = Math.max(30, ...wrapped.map((cell) => 13 + cell.length * 10))
      if (y + rowHeight > pageHeight - footerReserve) {
        addPage()
        drawTableHeader(table.headers, widths, aligns)
      }
      if (rowIndex % 2 === 0) {
        fill(doc, palette.soft)
        doc.rect(margin, y, contentWidth, rowHeight, 'F')
      }
      stroke(doc, palette.border)
      doc.setLineWidth(0.5)
      doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight)
      let x = margin
      row.forEach((cell, index) => {
        const align = aligns[index]
        const pad = 9
        const textX = align === 'right' ? x + widths[index] - pad : align === 'center' ? x + widths[index] / 2 : x + pad
        doc.setFont('helvetica', index === 0 ? 'bold' : 'normal')
        doc.setFontSize(8.6)
        textColor(doc, palette.ink)
        doc.text(wrapped[index], textX, y + 18, { align })
        x += widths[index]
      })
      y += rowHeight
    })
    y += 18
  }

  const drawMetrics = () => {
    if (!metrics.length) return
    const perRow = Math.min(4, Math.max(1, metrics.length))
    const gap = 9
    const cardWidth = (contentWidth - gap * (perRow - 1)) / perRow
    for (let index = 0; index < metrics.length; index += perRow) {
      const row = metrics.slice(index, index + perRow)
      const height = 64
      ensureSpace(height + 10)
      row.forEach((metric, metricIndex) => {
        const x = margin + metricIndex * (cardWidth + gap)
        fill(doc, palette.soft)
        stroke(doc, palette.border)
        doc.roundedRect(x, y, cardWidth, height, 8, 8, 'FD')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7)
        textColor(doc, palette.muted)
        doc.text(pdfText(metric.label).toUpperCase(), x + 10, y + 16)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(12)
        textColor(doc, palette.ink)
        const value = doc.splitTextToSize(pdfText(metric.value), cardWidth - 20).slice(0, 2)
        doc.text(value, x + 10, y + 35)
        if (metric.subtext) {
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(7)
          textColor(doc, palette.muted)
          doc.text(doc.splitTextToSize(pdfText(metric.subtext), cardWidth - 20).slice(0, 1), x + 10, y + 55)
        }
      })
      y += height + 10
    }
    y += 4
  }

  const drawHighlight = () => {
    if (!highlight) return
    const height = highlight.subtext ? 72 : 62
    ensureSpace(height + 14)
    fill(doc, palette.successSoft)
    stroke(doc, [195, 226, 210])
    doc.roundedRect(margin, y, contentWidth, height, 10, 10, 'FD')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    textColor(doc, palette.muted)
    doc.text(pdfText(highlight.label).toUpperCase(), margin + 16, y + 21)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(20)
    textColor(doc, palette.ink)
    doc.text(pdfText(highlight.value), pageWidth - margin - 16, y + 31, { align: 'right' })
    if (highlight.subtext) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.2)
      textColor(doc, palette.muted)
      doc.text(doc.splitTextToSize(pdfText(highlight.subtext), contentWidth - 32).slice(0, 2), margin + 16, y + 48)
    }
    y += height + 16
  }

  const drawLines = () => {
    if (!lines.length) return
    for (const raw of lines) {
      const wrapped = doc.splitTextToSize(pdfText(raw), contentWidth - 24)
      const lineHeight = 13
      const height = Math.max(32, wrapped.length * lineHeight + 18)
      ensureSpace(height + 8)
      fill(doc, palette.soft)
      doc.roundedRect(margin, y, contentWidth, height, 7, 7, 'F')
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      textColor(doc, palette.ink)
      doc.text(wrapped, margin + 12, y + 19)
      y += height + 8
    }
    y += 6
  }

  const drawNote = () => {
    if (!note) return
    const wrapped = doc.splitTextToSize(pdfText(note), contentWidth - 28)
    const height = Math.max(42, 26 + wrapped.length * 11)
    ensureSpace(height + 12)
    fill(doc, palette.accentSoft)
    doc.roundedRect(margin, y, contentWidth, height, 8, 8, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.2)
    textColor(doc, palette.accent)
    doc.text('NOTE', margin + 12, y + 16)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.3)
    textColor(doc, palette.ink)
    doc.text(wrapped, margin + 12, y + 31)
    y += height + 12
  }

  const drawSignature = () => {
    const label = branding.principalName || 'Principal / Authorized Signatory'
    const blockWidth = 180
    const blockHeight = signatureSource ? 78 : 48
    ensureSpace(blockHeight + 16)
    const x = pageWidth - margin - blockWidth
    if (signatureSource) {
      try {
        doc.addImage(signatureSource, imageFormat(signatureSource), x + 32, y, 116, 42, undefined, 'FAST')
      } catch { /* malformed signature is ignored */ }
    }
    const lineY = y + (signatureSource ? 48 : 16)
    stroke(doc, [180, 186, 198])
    doc.line(x + 12, lineY, x + blockWidth - 12, lineY)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    textColor(doc, palette.ink)
    doc.text(pdfText(label), x + blockWidth / 2, lineY + 14, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    textColor(doc, palette.muted)
    doc.text('Authorized signature', x + blockWidth / 2, lineY + 26, { align: 'center' })
    y += blockHeight
  }

  drawHeader(false)
  drawTitleBlock()
  drawDetails()
  drawTable()
  drawMetrics()
  drawHighlight()
  drawLines()
  drawNote()
  drawSignature()

  const pageCount = doc.getNumberOfPages()
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page)
    stroke(doc, palette.border)
    doc.setLineWidth(0.6)
    doc.line(margin, pageHeight - 44, pageWidth - margin, pageHeight - 44)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.6)
    textColor(doc, palette.muted)
    doc.text(pdfText(footer || 'Generated by EduFlow. Verify details before official use.'), margin, pageHeight - 27)
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 27, { align: 'right' })
  }

  return doc.output('blob')
}

export async function downloadBrandedPdf(filename: string, input: BrandedPdfInput) {
  const blob = await brandedPdfBlob(input)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function shareBrandedPdf({ filename, title, text, input }: { filename: string; title: string; text: string; input: BrandedPdfInput }) {
  const blob = await brandedPdfBlob(input)
  const file = new File([blob], filename, { type: 'application/pdf' })
  if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    await navigator.share({ title, text, files: [file] })
    return 'file' as const
  }
  if (navigator.share) {
    await navigator.share({ title, text })
    return 'text' as const
  }
  await navigator.clipboard?.writeText(text)
  return 'copied' as const
}

export function brandedHeaderHtml(branding: DocumentBranding) {
  const logo = branding.logo ? `<img class="doc-logo" src="${escapeHtml(branding.logo)}" alt="Institution logo">` : '<div class="doc-logo-fallback">E</div>'
  return `<div class="school-brand">${logo}<div><h1>${escapeHtml(branding.schoolName)}</h1><p>${escapeHtml(branding.address || '')}</p></div></div>`
}

export function brandedSignatureHtml(branding: DocumentBranding) {
  const signature = branding.principalSignature ? `<img class="principal-signature" src="${escapeHtml(branding.principalSignature)}" alt="Authorized signature">` : ''
  return `<div class="signature-block">${signature}<span></span><b>${escapeHtml(branding.principalName || 'Principal / Authorized Signatory')}</b><small>Authorized signature</small></div>`
}

export function printStandaloneDocument(title: string, bodyHtml: string) {
  const popup = window.open('', '_blank', 'noopener,noreferrer,width=900,height=1000')
  if (!popup) return false
  popup.document.open()
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    @page{size:A4;margin:14mm}*{box-sizing:border-box}body{font-family:Inter,Arial,Helvetica,sans-serif;color:#191f30;margin:0;background:#fff;font-size:13px}h1,h2,h3,p{margin:0}.sheet{max-width:790px;margin:0 auto;border-top:7px solid #4c5bbb;padding-top:22px}.doc-head{display:flex;justify-content:space-between;gap:22px;align-items:flex-start;border-bottom:1px solid #e0e4ed;padding-bottom:18px;margin-bottom:20px}.school-brand{display:flex;align-items:center;gap:13px;min-width:0}.doc-logo,.doc-logo-fallback{width:54px;height:54px;object-fit:contain;border-radius:12px}.doc-logo-fallback{display:grid;place-items:center;background:#eff2ff;color:#4c5bbb;font-weight:800;font-size:20px}.school-brand h1{font-size:22px;line-height:1.2}.school-brand p{color:#6b7184;margin-top:5px;line-height:1.45;max-width:420px}.doc-title{text-align:right;padding:10px 13px;background:#f2f4ff;border-radius:10px;min-width:210px}.doc-title b{display:block;font-size:16px}.doc-title span{display:block;color:#6d7484;margin-top:5px;font-size:11px}.details{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:18px 0}.item{border:1px solid #e3e6ee;background:#f9fafc;border-radius:9px;padding:10px 12px}.item span{display:block;color:#747b8d;font-size:10px;text-transform:uppercase;letter-spacing:.06em;font-weight:700}.item b{display:block;margin-top:5px;line-height:1.35}.total{margin-top:20px;padding:17px 18px;background:#ecf8f2;border:1px solid #c7e5d5;border-radius:12px;display:flex;justify-content:space-between;align-items:center}.total span{font-weight:700;color:#5f6877}.total strong{font-size:25px}table{width:100%;border-collapse:separate;border-spacing:0;margin-top:18px;border:1px solid #e3e6ee;border-radius:10px;overflow:hidden}th,td{padding:10px 11px;border-bottom:1px solid #e6e8ee;text-align:left}tr:last-child td{border-bottom:0}th{font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#fff;background:#4c5bbb}tbody tr:nth-child(even){background:#fafbfc}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin-top:18px}.summary div{border:1px solid #e3e6ee;background:#f9fafc;padding:11px;border-radius:9px}.summary span{display:block;color:#6d7484;font-size:10px;text-transform:uppercase;font-weight:700}.summary b{display:block;margin-top:5px;font-size:16px}.signature-block{width:205px;margin:38px 0 0 auto;text-align:center}.principal-signature{display:block;width:125px;height:48px;object-fit:contain;margin:0 auto 3px}.signature-block span{display:block;border-top:1px solid #aeb3bf}.signature-block b{display:block;margin-top:7px;font-size:11px}.signature-block small{display:block;margin-top:3px;color:#858b98;font-size:9px}.footer{margin-top:28px;border-top:1px solid #e5e7ed;padding-top:12px;color:#7c8391;font-size:10px;text-align:center}.rank-strip{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-top:15px}.rank-strip div{padding:10px;border:1px solid #dfe4f5;border-radius:9px;background:#f5f7ff}.rank-strip span{display:block;color:#69718a;font-size:10px;text-transform:uppercase;font-weight:700}.rank-strip b{display:block;margin-top:4px;font-size:15px}@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body>${bodyHtml}<script>window.addEventListener('load',()=>{window.focus();window.print();setTimeout(()=>window.close(),500)})<\/script></body></html>`)
  popup.document.close()
  return true
}
