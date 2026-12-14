# P0 · 分店餐单跨页查询

店员要能从本店所有可处理的餐单中找出新提交的单。原 [v16 对照](v16-branch-meals.md) 的“本页筛选”只处理当前页，第一页全被接收时会漏掉后页待接单。本轮替换这段逻辑，保留现有点单、退菜、上齐和收款规则。

核对版本为前端 [f52185d](https://github.com/shinnlove/weact-plus-web/commit/f52185d3e82ae83b389ab9ffc714996e6efdadfa)、PHP weact `020584f279c299cc27a8891aea372d0259f98486`、Java weact-plus [d85780d](https://github.com/shinnlove/weact-plus/commit/d85780d781599f52a505162c75c96c02b5c2885e)。

## 逐项核对

旧模板为 `APP/Modules/Subbranch/Tpl/CateOrder_orderView.html`。PHP 路径从 `Subbranch/Action/CateOrderAction.class.php` 到 `Service/Action/CateAction.class.php`。下表的 Java 路径均以 `/Subbranch/CateOrder/` 开头，由 `SubbranchController` 调用 `SubbranchService`。SQL 见 `SubbranchDaoMapper.xml`。

| 操作与旧 JS                                  | PHP 数据归属与读写                                                                                                                                | Java 参数与结果                                                                                                                                                                                                                                              | 页面、Mock 与回归                                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 进入门店接单，初始化表格及翻页（68–94 行）   | `read → getOrderListByPage` 查会话企业未删的 `cateordermain`                                                                                      | GET `read?page=1&rows=10` → `read → orders`。`BranchMealPageVO` 顶层 `total, rows`。按会话企业、消费分店、未删除、堂食或已付外送过滤，按下单时间和主键倒序                                                                                                   | `BranchMeals.readList` 使用原 Java 分页。演示额外提供每页 2 张方便复现，默认仍为 10 张。空店无预填单，越末页回退，跨店不可见                                                                                    |
| 查订单编号（145–162 行）                     | `conditionSearchOrder → getOrderInfoByPageQuery` 按企业和 `visual_number` 模糊查询                                                                | GET `conditionSearchOrder` 传 `page,rows,searchcontent`，仍调 `read → orders`。两个读入口也接受 POST，Java 只对展示编号做 LIKE                                                                                                                               | 搜索和状态取交集，清除编号保留状态，重置清空全部条件。用含加号的编号验证 URL 编码，保留服务端排序                                                                                                               |
| `newOrder`、`allRecievedOrder`（207–226 行） | 同一条件查询以 `searchcondition=receive_status` 配合 `searchcontent=0/1`，先过滤再分页                                                            | JSON 读入口无列选择，`SubbranchCateordermainForOrders.receive_status` 为接单标记。`OperationsSupport.offset` 限制每页 1–100 条，页码 1–100000，越界 400                                                                                                      | `readMealPage` 只从编号匹配范围按每批 100 条读取，按接单标记筛选后再分页。演示按 `fullyReturned` 单列全退，部分退保留原接单状态。测试 203 份匹配餐单及退清                                                      |
| `checkNewOrder`、批量接单、`remarkOrder`     | 旧计数按企业统计未接单。`orderReceiveConfirm → subbranchOrderReceive` 写接单标志，`remarkOrder` 写原单备注                                        | GET `checkNewOrder → newOrderCount` 返回 `errCode,newordernumber`。POST `orderReceiveConfirm` 传逗号拼接的 `orderlist`，走 `transition`。POST `remarkOrder` 传 `oid,remark`，走 `remark`。成功 `errCode=0,errMsg=ok`，非法入参 400，不可见 404，状态冲突 409 | 全店待接独立于检索结果。只勾当前页至多五张，变更筛选清空勾选。确认后重查并回退越界页。顾客追加时不覆盖正在编辑的备注、原勾选或收款核对，关闭后更新                                                              |
| 昵称、实付列（85–90 行）                     | `getOrderListByPage` 和 `getOrderInfoByPageQuery` 通过订单顾客的 `openid` 查未删除的 `wechatuserinfo.nickname`。原单实付来自 `pay_indeed`，单位元 | 列表 SQL 和 DTO 缺这两个字段。**PHP 有依据，Java 待补**                                                                                                                                                                                                      | 演示在 `readMealFacts` 复核分店读权限和门店授权，按本店可见餐单取虚构顾客昵称及账本 `payIndeed`。不改变 HTTP 响应，不展示顾客标识。缺值显示“—”，实付 0 与缺失分开。测试总价 28 元、实收 20 元及缺资料、跨店拒绝 |

[OpenAPI](../contracts/branch-meals.yaml)、[Axios](../packages/api/src/branchMeals.ts) 和 [Mock](../packages/mocks/src/branchMeals.ts) 沿用 `Accept: application/json`、BRANCH 会话与 `withCredentials`。仅 Mock 携演示 Bearer。写操作先 GET `/auth/status` 获取 `X-CSRF-Token`，再用 `application/x-www-form-urlencoded` 提交，失效或无权按 401/403 处理。未添加虚构的状态参数、顾客或收款接口。

[查询逻辑](../apps/subbranch/src/pages/mealQuery.ts) 在多批读取时复核顺序、主键与状态，连续两次一致才显示。遇到总数变化、短页或重复主键时从头重读，最多三轮。持续不一致时提示重新查询。进入筛选或刷新时重读数据，后台过期结果不能覆盖新条件。[门店接单页面](../apps/subbranch/src/pages/BranchMeals.vue) 保留全店新单计数和[原有顾客、店员追加规则](dining-additions.md)。

## 复验与边界

1. 用 `cafe.chen` 登录分店，进入门店接单。顾客在 CateIndustry 7 桌连续提交三轮，第一轮无需先接单。每页选 2 张，在第 1 页勾选两张后批量接单。
2. 选“新提交 · 待接单”，应看到原第 2 页的首轮餐单，共 1 张、1 / 1 页。输入该编号，改选“已接收 · 已接单”，应无匹配结果，全店待接仍为 1。
3. 回到待接，打开备注，在顾客端追加。保存后核对原单备注和新一轮，再用门店代点。整轮退清后只在全部和已全退中显示。模拟收款前后分别检查总价和实收。

[单元与 HTTP 契约回归](../tests/branch-meals.test.ts) 和 [Playwright 跨端回归](../tests/branch-meals.spec.ts) 使用虚构数据。Java 仅做源码静态核查，未做真实联调或支付。跨请求没有服务端一致性快照，大店状态筛选请求数随匹配餐单数增长，可先按编号缩小范围。Java 原生状态分页、昵称、实收和逐菜退清字段仍待补，线上构建不启用演示专属数据。
