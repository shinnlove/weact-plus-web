import { spring, type Product, type ProductInput } from '@weact/api'
import { balances, fromLedger, ledger, productPath, productPost, shelf } from './productSource'

// Java 现有建款入口负责预分配图片所属的商品编号。仅从惰性模板提取字段，不执行或挂载返回的页面。
async function formMeta(id: string | undefined, apparel: boolean) {
  const path = id
    ? 'editProductDetail?product_id=' + encodeURIComponent(id)
    : apparel
      ? 'addCostumesProduct'
      : 'addCommodityProduct'
  const response = await fetch('/Admin/ProductManage/' + path, {
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
  })
  if (!response.ok) throw Error('商品资料读取失败，请核对登录和商品权限')
  const template = document.createElement('template')
  template.innerHTML = await response.text()
  const form = template.content.querySelector<HTMLFormElement>('#product-form')
  if (!form) throw Error('未取得商品编辑资料，请刷新后重试')
  const fields = new FormData(form)
  const field = (k: string) => String(fields.get(k) ?? '')
  const pid = field('product_id')
  if (!pid || (id && pid !== id) || field('product_type') !== (apparel ? '2' : '5'))
    throw Error('商品资料已变化，请重新打开')
  const images = Array.from(form.querySelectorAll<HTMLElement>('#gallery figure')).map((row) => ({
    id: row.dataset.id || '',
    path: row.querySelector('img')?.getAttribute('src') || '',
  }))
  return { pid, field, images }
}

function blocks(html: string) {
  const doc = document.createElement('template')
  doc.innerHTML = html
  const content: NonNullable<ProductInput['content']> = []
  function read(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent?.trim()
      if (value) content.push({ type: 'text', value })
    } else if (node instanceof Element) {
      if (['STYLE', 'SCRIPT'].includes(node.tagName)) return
      if (node.tagName === 'IMG') {
        const value = node.getAttribute('src') || ''
        if (/^\/(?!\/)/.test(value)) content.push({ type: 'image', value })
      } else if (/^H[1-6]$/.test(node.tagName) && node.textContent)
        content.push({ type: 'heading', value: node.textContent })
      else node.childNodes.forEach(read)
    }
  }
  doc.content.childNodes.forEach(read)
  return content
}

export async function editorProduct(row: Product): Promise<Product> {
  const { images, field } = await formMeta(row.id, row.kind === 'apparel')
  const commission = field('cutinp')
  const content = blocks(field('html_description'))
  return {
    ...row,
    sex: field('sex') === '2' ? '女' : field('sex') === '1' ? '男' : '通用',
    weight: Number(field('weight')),
    material: field('material'),
    images: images.map((x) => x.path),
    delivery: field('loginp') === '1' ? 'pickup' : 'both',
    postage: field('expinp') === '1' ? 'template' : 'free',
    commission: {
      type: commission === '1' ? 'percent' : commission === '2' ? 'fixed' : 'none',
      value: Number(field(commission === '1' ? 'proper' : 'proamo')) || 0,
    },
    rewardPoints: Number(field('retamo')),
    exchangeEnabled: field('scoinp') === '1',
    exchangeRules: ([1, 2, 3] as const).map((level) => ({
      level,
      enabled: field('level' + level + '_switch') === '1',
      points: Number(field('level' + level + '_score')),
    })),
    description: content[0]?.type === 'text' ? content.shift()!.value : '',
    content,
  }
}

const send = spring({ token: () => '' })
async function upload(pid: string, src: string, inline: boolean) {
  if (!/^data:image\/(?:png|jpeg|webp);base64,/.test(src)) throw Error('请重新选择商品图片')
  let image = await (await fetch(src)).blob()
  if (image.type === 'image/webp') {
    const bitmap = await createImageBitmap(image)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('图片转换失败'))), 'image/jpeg', 0.9),
    )
  }
  const body = new FormData()
  body.append('file', image, image.type === 'image/png' ? 'item.png' : 'item.jpg')
  const url = inline ? 'ueditorImageUpload?product_id=' : 'productImageUpload?pid='
  type Receipt = { imgId: string; uploadpath: string; url: string }
  const data = await send<{ data: Receipt } & Receipt>(productPath + url + encodeURIComponent(pid), body)
  return data.data ?? data
}

function escape(value: string) {
  const node = document.createElement('span')
  node.textContent = value
  return node.innerHTML.replaceAll('"', '&quot;')
}

export async function saveProduct(data: ProductInput, id?: string) {
  const apparel = data.kind === 'apparel'
  const { field, images, pid } = await formMeta(id, apparel)
  const f = new URLSearchParams({
    product_id: pid,
    product_type: apparel ? '2' : '5',
    nav_id: data.categoryId || '',
    product_name: data.name,
    product_number: data.code,
    units: data.unit || '件',
    material: data.material || '',
    current_price: String(data.price),
    original_price: String(data.originalPrice ?? data.price),
    weight: String(data.weight ?? 0),
    sex: data.sex === '男' ? '1' : data.sex === '女' ? '2' : '0',
    expinp: data.postage === 'template' ? '1' : '0',
    loginp: data.delivery === 'pickup' ? '1' : '0',
    cutinp: data.commission?.type === 'fixed' ? '2' : data.commission?.type === 'percent' ? '1' : '0',
    proper: String(data.commission?.value || 0),
    proamo: String(data.commission?.value || 0),
    buyinp: data.rewardPoints ? '1' : '0',
    retamo: String(data.rewardPoints || 0),
    scoinp: data.exchangeEnabled == null ? field('scoinp') || '0' : data.exchangeEnabled ? '1' : '0',
  })
  await productPost('checkModifyProduct', {
    type: id ? 'edit' : 'add',
    nav_type: apparel ? '2' : '5',
    nav_id: data.categoryId || '',
    product_name: data.name,
  })
  for (const level of [1, 2, 3]) {
    const rule = data.exchangeRules?.find((r) => r.level === level)
    const key = 'level' + level
    if (rule ? rule.enabled : field(key + '_switch') === '1') f.set(key + '_switch', '1')
    f.set(key + '_score', rule ? String(rule.points) : field(key + '_score') || '0')
  }
  const current = id ? await balances(id) : []
  for (const sku of data.skus) {
    if (apparel) f.append('colorList', sku.color)
    const existing = current.find((s) => s.sizecolor_id === sku.id)
    if (sku.id && !existing) throw Error('规格已变更，请重新打开')
    f.append('amountList', String(existing?.sku_storage_left ?? sku.stock))
    f.append('codeList', sku.barcode || '')
    f.append('sizeList', sku.size)
    f.append('orderList', String(sku.sortOrder ?? 0))
  }
  const pictures = data.images ?? [data.image]
  for (const src of pictures) {
    if (images.some((row) => row.path === src)) continue
    const uploaded = await upload(pid, src, false)
    if (!uploaded.imgId || !uploaded.uploadpath) throw Error('商品图上传未确认')
    f.append('imgidlist', uploaded.imgId)
    f.append('imgpathlist', uploaded.uploadpath)
  }
  for (const row of images) if (!pictures.includes(row.path)) f.append('delimglist', row.id)
  let html = data.description ? '<p>' + escape(data.description) + '</p>' : ''
  for (const block of data.content || []) {
    if (block.type === 'image') {
      const src = block.value.startsWith('data:')
        ? (await upload(pid, block.value, true)).url
        : block.value
      if (!/^\/(?!\/)/.test(src)) throw Error('详情图片路径无效')
      html += '<img src="' + escape(src) + '" alt="">'
    } else {
      const tag = block.type === 'text' ? 'p' : 'h2'
      html += '<' + tag + '>' + escape(block.value) + '</' + tag + '>'
    }
  }
  const prior = field('html_description')
  const previous = blocks(prior)
  if (id && JSON.stringify(previous) === JSON.stringify(blocks(html))) html = prior
  f.set('html_description', html)
  const result = await productPost<string>(
    (id ? 'edit' : 'add') + (apparel ? 'Costumes' : 'Commodity') + 'Confirm',
    f,
  )
  if (result !== pid) throw Error('商品回执异常，请刷新核实后再操作')
  const saved = (await ledger()).find((r) => r.product_id === pid)
  if (!saved) throw Error('已提交商品，请刷新列表核实')
  const product = fromLedger(saved, await balances(pid))
  if (product.active !== data.active) {
    try {
      await shelf([pid], data.active)
      product.active = data.active
    } catch {
      throw Error('商品已保存，上下架未确认，请关闭后刷新列表核实，勿重复提交')
    }
  }
  return product
}
