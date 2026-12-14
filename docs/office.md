# 微动双后台 · 页面与交互验收

> 本次复核的 9 份模板对应 [五项 P0 页面与交互](p0.md)。以下保留双后台首次迁移范围和当时的验收记录。

适用范围为本次手动前端迁移。前端基线为 [master f952c48](https://github.com/shinnlove/weact-plus-web/commit/f952c481b9beac6fbb0a3579a9ffcdf878f95b88)。#17 已关闭且未合入。本次从主干单独交付，接单、加餐和结账已重新走查。原微动 ThinkPHP 3.1.3 的模板与 Action 按原包核对，旧版基线为 `020584f279c299cc27a8891aea372d0259f98486`。Java 核对版本为 `204ff64f7719ada7a81dfa6dc02def2f795997e6`，再次比较至 `cbd70723bc22b7152bb4439dc1f1fa8a49c6e08d` 仅 README、说明及图片变化。未写入后端。

## 如何验收

用 Chrome 打开 `dist-demo/WeAct.html`。首次使用请只填虚构资料。所有交易、支付、公众号授权与发布均为本机演练。不会发送外部消息或从网络拉取素材。一个目录中可以切换四个应用，各后台有独立的会话、可见菜单和操作范围。服装与咖啡分属两个模拟企业。

| 入口 | 账号 | 建议走查 |
| --- | --- | --- |
| Admin | `suchuan.ops` | 新增商品、授权金华、从云库分拨，接着查看对应单据。试用活动、素材、顾客问题、会员权益与收银。 |
| Subbranch | `jinhua.chen` | 查本店授权商品，确认分拨收货，向杭州调拨，查看本店订单、券码核销和核销记录。 |
| Subbranch | `hangzhou.lin` | 返回账号菜单先退出，改用收货分店登录，核对调入数量。上海店不能接浙江区域调拨。 |
| Admin | `cafe.owner` | 在餐饮商家菜品中编辑单价、会员价、分类、单位及封面，勾选后设置人气、上下架。 |
| Subbranch 与 CateIndustry | `cafe.chen` 和餐饮顾客 | 在总览选「同屏加餐」。分店如已登录服装店需先退出。7 桌点两杯拿铁，顾客直接追加一杯，分店退一杯并代点一杯美式。三轮分别选现金，接单并合收 78 元。付清再点开新单。见[手动修订](dining-additions.md)。 |
| WeMall 与 Admin | 商城顾客和 `suchuan.ops` | 在原在线提问提交问题，客服答复后顾客追问。核对原问题标记由待处理变已解决，再回到待处理。演示扩展的分店会话、手工快捷回复与原入口分开。 |

「查原页面」按模板、功能和操作检索。清单见 [legacy.mjs](../scripts/legacy.mjs)。Admin 159 份、Subbranch 9 份，其中 147 份 Admin 与 9 份 Subbranch 可以定位到操作入口。其余 7 份占位、5 份开发样例保留原因。详情、弹窗和成功页归入原所属业务。模板定位只用于寻找功能，不能据此认定原系统每个按钮和接口均已验收。

## 逐操作依据

各组对照表记录 PHP 模板与 JS 触发、Action 和数据归属、Java 参数和读写差异、Vue 及演练边界。新接口只按已核对的方法与表单调用。各模块文档中的纯演示页面只操作本机数据。

| 角色与操作 | 依据及差异 | 代表性验证 |
| --- | --- | --- |
| 分店接单、查单、整单上齐、加餐与收款 | [门店餐单及顾客端](v16-branch-meals.md) | branch-meals、test-pair，覆盖未接、已接未付、重复确认和付款渠道冲突 |
| 商家授权分店账号与动态菜单 | [分店授权](v13-authority.md)、[菜单分档](menu-mapping.md) | access、authority、console，验证权限收回和受限账号 |
| 门店开关、营业资料、位置与二维码 | [门店管理](office-sites.md#门店与位置) | directory、sites，验证停业、二维码预览、删除依赖约束 |
| 商品分类、服装与普通商品编辑、ERP、分拨与区域调拨 | [商品和销售资格](office-catalog.md) | admin-products、categories、catalog-completion、erp、stock、console |
| 服装订单、普通发货、分店批量标注、隐藏恢复、邮费与售后 | [订单和履约](office-trade.md) | orders、carriers、postage、refunds、trade-completion |
| 券、会员与权益、积分上下架、兑换及实体店导购 | [会员与核销](office-community.md) | community、coupon-console、guides、score-shelf、mall-coupons |
| 顾客提问、客服追踪、企业设置、公众号、粉丝、素材和消息 | [咨询和公众号](office-official.md) | questions、official、support，答复、追问、删除、素材引用保护 |
| 餐饮商家菜品、微动收银与微支付通知 | 下表及[收银和流水](office-trade.md) | office、counter、trade-completion，拒绝跨商家和重复记账 |
| 商品活动、抽奖、题库、福利、礼品 | [活动与权益](office-promos.md) | promos、gifts，模拟选品、中奖状态、领取与发放 |
| 分销、微站与商城陈列 | [分销与页面设置](office-sites.md) | sites，验证上下级导航、商品绑定、预览和保存 |

## 登录、安全与商家菜品

| 原页面触发 | PHP 与旧数据归属 | Java 和请求边界 | 新版行为及验收 |
| --- | --- | --- | --- |
| 两端 Index_index 登录、换验证码 | Admin IndexRequestAction.login 使用 account、password、verify。Subbranch IndexAction.login 使用 acc、pwd、ver，并读 login_subbranch。两端各自验证会话 | 沿用前端基线模拟会话。真实 SSO 与验证码未联调，不把本地登录接口当成 Java 登录凭据 | Login.vue、session.ts、signIn.ts 和 engine.ts。演示验证码初次预填，更换后旧码无效。登录失败后更新已消耗的码。两个入口各自验账号、停用和服务状态。 |
| Enterprise_main、Service_index、Index_welcome、Invalid_invalidRight | 企业与分店各自加载菜单和工作台。旧无权页只作提示 | Plan 和手工调整为模拟样本，真实授权由服务端裁定 | Frame.vue 菜单可搜索，保留面包屑和标签。未授权直达回到允许的首项并提示。额外管理操作仅授予指定商家身份。 |
| Index_register 校验并提交 | 模板有账号、两次密码、联系人、电话、邮箱和重复账号判断。模板指向 Index/register，现有 IndexAction 未核到注册实现 | 未确认账号创建和服务开通契约 | Registration.vue 校验必填、两次一致、重复演示账号和邮箱。校验后清空密码，明确未创建账号。 |
| SystemSecurity_safetyCenter 修改密码 | checkOldPwd 接收 op，alterPwdConfirm 用 op、cp 变更当前企业资料。沿用旧页面实际 4 至 16 位校验 | 未核到同名 Java 写契约，只在本机演示 | Security.vue 验原密码与确认值。按账号存储加盐校验值，修改后须重新登录，旧会话下次操作被拒。 |
| CateManage_cateView 读表和搜索 | CateManageRequestAction.read、searchCate 按 e_id 查询未删除菜品 | CateManageController → CateManageService.read。GET read 或 searchCate，page、rows、searchcontent，返回 total、rows | Dishes.vue → catering.merchant → handleDish。仅 cafe.owner 有权。分店不能用此接口写本店菜单。 |
| CateManage_addCate、editCate 点击保存 | addCateConfirm、editCateConfirm 写 cate、cateimage。页面要求名称、两种非负价格、简介、封面。保留分类、推荐度、辣度、新品和自定义单位 | POST 同名表单，cid、cun、cna、cuu、una、cct、cpr、mpr、brd、des、crl、chl、checked、mip、mii。校验商家叶子导航和价格精度，成功 errCode=0、cate_id。新菜品下架 | 编辑详情缺全量读取模型，演示从当前企业历史表单读取。选图本机压缩预览，传本地演示路径，真实媒体上传和编辑表单未启用。 |
| CateManage_cateView 勾选后上下架、设置人气、删除 | cateFromShelf、cateMarkPop、delCate，以菜品 ID 集合操作企业自有记录 | POST rowdata 为逗号分隔 ID，type 为 on/off，lable 沿用 ok/no。成功 errCode=0、errMsg=ok。非法参数 400，未授权 403，未找到 404，状态冲突 409 | [商家菜品契约](../contracts/merchant-dishes.yaml)、[Mock](../packages/mocks/src/merchantDishes.ts)、[表单和权限](../tests/office.test.ts)。任一越界阻止整批，软删除保留原单。 |

已核实的商家菜品方法使用 `/Admin/CateManageRequest/`。写入前读取 `/auth/status`，提交 `X-CSRF-Token` 与 URL 编码表单。MSW 和离线 Axios 适配共用同一 Mock 路由。原模板缺少杯型、咖啡浓度这类多规格计价依据，本次不将服装 SKU 套入餐饮。

## 验收边界

- `pnpm test`、`pnpm build`、`pnpm test:e2e` 验证 Mock 业务和交互。`pnpm build:demo` 后分别运行 `pnpm test:demo` 与 `pnpm test:office`。后者只检查两个登录页、54 个业务入口、渲染和权限，业务断言在专门用例中。
- `pnpm build:api` 校验编译及演示账号、模拟会话和 MSW 残留。未与真实 Java 环境联调。原型路径 `/api` 仍有待替换项，具体见各组对照表。商家纯本地模块不注册到联调构建。
- 已证实的历史差异按原业务范围处理。协商撤销只隐藏该商家订单，外部券录入原处理未入库，原注册页缺开通写入。未证实的分销冻结、真实分账、逐菜制作及呼叫没有仿造。按份退菜由用户确认，当前仅限模拟。实体店导购按成交绑定核算，线上云总店不产生导购评价。
- 图片、公众号发布、微信支付配置、活动、页面陈列、柜台收款及分销均使用虚构数据和本地预览。未接文件服务器、真实支付、外部消息或公众号回调。浏览器账本不承担生产权限或交易一致性。
