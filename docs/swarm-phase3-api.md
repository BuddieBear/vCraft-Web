# P3 · Đo API danh mục

**PASS cho rà soát tĩnh** tại `5069be682a754699453f61a8830be05507f50096`. Chưa chạy tải hoặc EXPLAIN trên cơ sở dữ liệu thử. Chưa có bằng chứng về lỗi hiệu năng hoặc N+1. Phạm vi theo [đầu vào P3](phase-inputs.md#L44-L54).

## Mẫu đo Node

Chỉ dùng dịch vụ và PostgreSQL thử riêng. Cố định SHA, CPU, RAM, phiên bản Node và PostgreSQL, giới hạn kết nối, cache, mạng và mã bộ dữ liệu. Chạy riêng mỗi mức 100, 500, 1.000 sản phẩm từ 10 xưởng công khai. Giữ bộ lọc email demo. Trước khi đo, duyệt hết trang ở limit 12, so thứ tự và tập ID với dữ liệu sinh, kiểm tra trùng, thiếu và 10 xưởng. Trang cuối lần lượt là 9, 42, 84 với 4, 8, 4 hàng.

Đề xuất lưu đoạn dưới ở thư mục thử dưới tên `bench.mjs`, dùng Node ≥ 22.11. Chạy `node bench.mjs 3401 cases-500.json > run-500.jsonl` với cổng thử tương ứng. Tệp JSON là mảng các ca, mỗi ca gồm `name`, `path` bắt đầu bằng `/api/products`, `ids` là mảng ID kỳ vọng theo thứ tự từ dữ liệu sinh và `pagination` gồm page, limit, hasNext. Chi tiết chỉ có một ID và bỏ pagination.

Tạo từng ca độc lập trên `/api/products?storefront=true&limit=12&page=1`. Lần lượt giữ nguyên, thêm `q=l%E1%BB%A5a`, `q=lua`, tên xưởng hiếm, chuỗi không khớp, `inStock=true&sort=asc`, `sort=desc`, `sort=newest`, hoặc kết hợp category, artisanId, minPrice và maxPrice có kết quả. Đổi page thành 2 và trang cuối cho hai ca phân trang. Dùng thêm `/api/products/by-slug/<slug>?storefront=true` với slug công khai. Kiểm tra hai cách viết lụa cho cùng thứ tự ID. [Controller](../backend/src/controllers/products.controller.js#L19-L57) mặc định limit 24 nên cần gửi rõ 12.

```js
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
const [port, file] = process.argv.slice(2)
if (!/^\d{1,5}$/.test(port)) throw Error('Invalid test port')
const origin = new URL('http://127.0.0.1:' + port).origin
for (const test of JSON.parse(readFileSync(file, 'utf8'))) {
  const url = new URL(test.path, origin)
  if (url.origin !== origin || !/^\/api\/products(?:\/by-slug\/[^/]+)?$/.test(url.pathname))
    throw Error('Invalid test URL')
  async function sample() {
    const start = performance.now()
    let status = 0, bytes = 0
    try {
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) })
      status = r.status
      const body = await r.arrayBuffer()
      const ms = performance.now() - start
      bytes = body.byteLength
      const {data, pagination} = JSON.parse(Buffer.from(body).toString())
      const ids = Array.isArray(data) ? data.map(x => x.id) : [data.id]
      const ok = status === 200 && isDeepStrictEqual(ids, test.ids)
        && isDeepStrictEqual(pagination, test.pagination)
      return {status, bytes, ms, ok}
    } catch (e) {
      return {status, bytes, ms: performance.now() - start, ok: false, error: e.name}
    }
  }
  for (const concurrency of [1, 10]) {
    async function batch(n) {
      const rows = []
      let next = 0
      await Promise.all(Array.from({length: concurrency}, async () => {
        while (next++ < n) rows.push(await sample())
      }))
      return rows
    }
    const warm = await batch(20)
    const bad = warm.filter(x => !x.ok)
    if (bad.length) throw Error(JSON.stringify({name: test.name, concurrency, bad}))
    const rows = await batch(100)
    const valid = rows.filter(x => x.ok)
    const times = valid.map(x => x.ms).sort((a,b) => a-b)
    const p = q => times[Math.ceil(times.length * q) - 1] ?? null
    console.log(JSON.stringify({name: test.name, path: test.path, concurrency,
      n: rows.length, failures: rows.length - valid.length,
      http5xx: rows.filter(x => x.status >= 500 && x.status < 600).length,
      p50ms: p(.50), p95ms: p(.95),
      meanBytes: valid.length ? valid.reduce((s,x) => s + x.bytes, 0) / valid.length : null,
      rows}))
    if (valid.length !== 100) process.exitCode = 1
  }
}
```

Mỗi ca và mức đồng thời có 20 yêu cầu làm nóng riêng rồi 100 lượt, tối đa 1 hoặc 10 yêu cầu đang chờ. Đo từ trước fetch đến khi đọc hết thân phản hồi. Phân vị theo hạng làm tròn lên trên các phản hồi đúng. Lưu mọi lỗi kể cả 429, timeout và sai ID. Nếu thiếu 100 mẫu hợp lệ, giữ báo cáo lỗi và chạy lại sau khi tìm nguyên nhân. Byte là kích thước thân đã giải nén. Đo byte ảnh và lưu lượng truyền riêng trong trình duyệt. [Mục tiêu nhóm](roadmap-bao-ve.md#L44-L49) ở 500 sản phẩm là p95 API danh mục ≤ 500 ms khi đồng thời 10, không 5xx. Báo riêng 1.000 sản phẩm.

## SQL và quyết định tối ưu

- [Service](../backend/src/services/products.service.js#L12-L17) lấy tối đa 13 hàng, bỏ hàng kiểm tra trang sau. [Repository](../backend/src/repositories/products.repository.js#L31-L103) dùng findMany kèm danh mục và xưởng. Khi có q, giao dịch RepeatableRead đọc ID trước, chỉ đọc thêm dữ liệu nếu có ID. Số lời gọi Prisma không xác định được số câu SQL.
- [Client](../backend/src/database/prisma.js#L4) chưa bật sự kiện query. Trong tiến trình đo riêng, thêm `log: [{ level: "query", emit: "event" }]` vào constructor và đăng ký một lần `prisma.$on("query", handler)`. Đếm riêng SELECT và lệnh giao dịch, không lưu tham số. Chụp bộ đếm sau khởi động và sau khi toàn bộ yêu cầu hoàn tất trên tiến trình không có tải khác. Với 1 người dùng, lấy chênh lệch từng yêu cầu. Với 10, lấy tổng chênh lệch chia số yêu cầu server xử lý cùng ca. So limit 1, 12, 24 để phát hiện số câu SQL tăng theo số thẻ. Đo lại độ trễ khi tắt ghi sự kiện.
- [Migration](../prisma/migrations/20261108000000_init_postgresql/migration.sql#L211-L231) có slug duy nhất, chỉ mục xưởng, danh mục, giá, trạng thái đăng và GIN trigram trên tên gốc. [SQL tìm kiếm](../backend/src/database/postgresql/product-search.js#L7-L40) dùng strpos sau chuẩn hóa ký tự và khoảng trắng trên tên sản phẩm, chất liệu, danh mục và xưởng. Biểu thức này không khớp trực tiếp chỉ mục tên gốc. Ưu tiên đo ca không khớp vì có thể phải thử cả bốn trường trên nhiều hàng dù không có bước đọc theo ID.
- Sau khi nạp dữ liệu, chạy ANALYZE trên bốn bảng thử. Ngoài đợt đo, chạy `EXPLAIN (ANALYZE, BUFFERS)` với SELECT và giá trị mẫu thực tế. So hàng bị lọc, số vòng lặp, bộ đệm, kiểu sắp xếp và thời gian trang đầu với trang cuối, có và không có q. Nếu chuẩn hóa chiếm phần lớn thời gian, thử lưu trường chuẩn hóa và đối chiếu dấu, khoảng trắng, ký tự đặc biệt, thứ tự và phân trang. Nếu sắp xếp mới nhất chi phối, thử chỉ mục `(created_at DESC, slug ASC) WHERE is_published` trên bản thử. Chỉ giữ thay đổi cải thiện số đo lặp lại với cùng dữ liệu và kết quả đúng.
