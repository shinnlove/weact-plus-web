# 商户后台菜单与授权

云总店和分店各自登录，各自接收菜单树和操作权限。演示中的四档套餐用来验证前后端接口和页面行为，正式产品的套餐权益仍需业务确认。

## PHP 中的授权链路

以下文件均相对原项目的 `APP/Modules/` 目录。行号指向相关逻辑的起点。

| 位置                                                                                                                                                 | 原有行为                                                                                                                             | 迁移时的处理                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `Admin/Action/IndexRequestAction.class.php` 第 43 行，`Admin/Action/EnterpriseAction.class.php` 第 42 行，`Admin/Tpl/Enterprise_main.html` 第 377 行 | 云总店登录后按当前企业、服务起止日和删除标记查 `e_service_info`，按层级、排序号排列，用 `father_id` 与 `servicenav_id` 组装三级菜单  | 保留服务有效期和父子关系，由接口下发已授权的树，客户端按顺序递归渲染   |
| `Subbranch/Action/IndexAction.class.php` 第 45 行，`Subbranch/Action/ServiceAction.class.php` 第 28 行，`Subbranch/Tpl/Service_index.html` 第 382 行 | 分店登录检查服务期与 `auth_open`。主框架从 `subservicenav` 读取全部未删除节点，按 `sub_servicenav_id` 组树，这一步没有按分店套餐过滤 | 演示中为分店增加套餐筛选，仍使用独立的分店路由和数据范围               |
| `SuperAdmin/Action/EnterpriseAuthAction.class.php` 第 139 行和第 69 行                                                                               | 新开企业时写入 `service_version = 0`，把未删除的 `standardservice` 项写入 `enterpriseservice`。续期同步调整服务截止日                | 这两处未给出按四档套餐重算订单权益的规则                               |
| `Admin/Action/SubbranchAuthorizeAction.class.php` 第 86 行和第 105 行                                                                                | `showServicenav` 包含三档累计条件，未返回完整结果。另有 `serlist` 批量写入企业服务的代码                                             | 这里能看出手工选择服务的意图，无法据此确定完整的增补、收回和续期优先级 |
| `Admin/Action/NavigationMenuAction.class.php` 第 3 行                                                                                                | 维护微商城总导航、二级样式与悬浮导航，操作 `navigation` 表                                                                           | 这部分只影响顾客看到的商城导航，不参与后台授权                         |

云总店 `OrderManageAction` 与分店 `ProOrderAction` 各有订单页面。新后台把查看、接单与发货、改价、取消审批拆成四个权限。云总店的 ERP 台账和批量导入对应 `Admin/Action/ProductManageAction.class.php` 第 262 行和第 270 行，商品移入回收站可见 `Admin/Action/ProductManageRequestAction.class.php` 第 1945 行。

## 本地演示

可在相应登录页切换演示身份，密码均为 `weact123`。每档包含上一档的能力，分店只能处理本店业务，只有收货门店可以确认收货。

| 演示套餐 | 云总店账号       | 分店账号                                     | 本档增加的能力                                                                                                                           |
| -------- | ---------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Plus     | `suchuan.plus`   | `jinhua.plus`                                | 工作台、商品查看与本端允许的商品维护                                                                                                     |
| Pro100   | `suchuan.pro100` | `jinhua.pro100`                              | 订单管理。总店查看全部订单，分店查看本店订单，按订单状态执行接单、发货等操作                                                             |
| Pro200   | `suchuan.pro200` | `jinhua.pro200`                              | 订单改价、售后查询、库存单据、会员、导购、兑换单与评价查看。总店可查看 ERP 台账、授权商品和分拨，分店可区域调拨和收货                    |
| Ultra    | `suchuan.ops`    | `jinhua.chen`、`hangzhou.lin`、`shanghai.wu` | 总店增加批量导入、回收站、退单、退款审核、优惠券、会员维护与积分管理。分店增加本店验券核销。两端按范围管理分店导购、处理兑换单和回复评价 |

| 与标准账号对照                        | 预期结果                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------- |
| `suchuan.extra` 与 `suchuan.plus`     | 手工增补 `order:read` 后可见“订单管理 → 全部订单”，仅可查看                |
| `suchuan.limited` 与 `suchuan.pro200` | 收回 `order:read` 后，订单菜单与依赖的操作权限一并移除。商品和分拨不受影响 |
| `jinhua.limited` 与 `jinhua.pro200`   | 仅收回 `order:price`，仍可查看、接单和发货                                 |
| `suchuan.read`、`jinhua.read`         | 只读账号可以查看工作台和商品，无写入权限                                   |
| `suchuan.expired`、`jinhua.expired`   | 服务过期，登录被拒绝                                                       |

## 授权边界

演示账号和手工调整记录在 `packages/mocks/src/fixtures.ts`，调整直接随账号配置，当前没有超管授权编辑页面。`packages/mocks/src/access.ts` 按套餐取基础权限，加上手工增补，再移除手工收回项。同一权限同时增补和收回时，收回生效。随后限定后台、角色和操作依赖，最后只为有可见子项的栏目生成父菜单。

售后列表需要 `refund:read` 和 `order:read`，查看普通订单时仍展示该单售后摘要与流水。只有云总店可以通过 `refund:review` 审核，收回订单写权限会同时收回审核。云总店通过 `coupon:manage` 管理活动，分店通过 `coupon:redeem` 核销。两者不能跨应用增补。核销记录按实际消费门店校验。

会员查询需要 `member:read`，分店仅收到本店归属会员的脱敏摘要。会员资料写入、积分管理、会员卡设置分别需要总店的 `member:write`、`member:points`、`member:program`。积分商品还需 `product:write`。商品资料编辑与独立积分商品页均校验换购规则写权限。

导购查询需要 `guide:read`。因详情包含业绩与最近订单，收回订单查询会同步收回导购查询及 `guide:write`。会员和导购菜单均依赖商品查看所提供的门店范围。分店只能维护本店导购。

兑换单需要 `redemption:read`，交付和取消还需 `redemption:write` 与 `order:write`。评价需要 `review:read`，回复需要 `review:reply`。收回 `order:read` 会移除两组权限。Pro200 可查询，Ultra 可处理。总店可查看全品牌数据，分店只可操作本店数据。线上云总店的交易由 Admin 处理。

正式接口应从登录和 `/me` 返回有效的 `menus` 和 `permissions`。前端仅挂载本端已注册且出现在菜单中的路由，依据操作权限显示按钮。服务端还需对每次请求校验服务期、身份、数据归属、操作权限与业务状态。客户端隐藏菜单无法替代这些检查。

云总店 Ultra 的「商品管理 → 商品分类」使用 `category:write`，写操作还需 `product:write`。允许总店商品编辑器用 `product:read` 读取可选分类，分店不能调用品牌分类维护接口。

「订单管理 → 常用快递公司」由云总店 Ultra 使用 `carrier:manage` 管理。两个后台具备 `order:write` 的账号可在发货和修改物流时读取列表，保留手工输入。

「在线客服」由总店统一接待。Pro200 可查看品牌咨询和快捷回复，Ultra 另有 `support:reply` 与 `support:templates`，可回复、标记解决和维护快捷回复。分店账号无法进入品牌客服，WeMall 顾客只能读取自己的咨询。

总店「会员管理 → 礼品活动」的查询和维护使用 `gift:read`、`gift:manage`。Pro200 只读，Ultra 可管理、核验、发放，均需要会员查看权限。功能总览中的快捷入口沿用当前账号的授权边界，未登录时先登录，不能通过深链绕过权限。
