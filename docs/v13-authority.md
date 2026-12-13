# v13 分店账号与企业已授权服务

云总店管理本品牌的分店登录账号，运营人员查看本企业当前有效的服务。分店账号开关、分店营业状态、企业套餐期限各自独立。延续 v12 单版提交 63872e4880d8794e1a5f05b8af65a333f9353906。

核对 shinnlove/weact 020584f279c299cc27a8891aea372d0259f98486 的 APP/Modules 与 shinnlove/weact-plus 444e030200ac9f87647c7a0f9ac8a46d09af6dbe。独立后端依据包括 SubbranchAuthorityMysqlTest、SubbranchAuthorizeDaoMapper.xml、EnterpriseDaoMapper.xml、BranchAuthorizationResult、MerchantDashboard 和 OperationsSupport.offset。测试用例按语义重新构造，只用虚构数据。

## 操作及边界

[OpenAPI](../contracts/authority.yaml) 与 packages/api/src/authority.ts 对应。云总店会话用浏览器 Cookie，写请求从 GET /auth/status 取 csrfToken 放入 X-CSRF-Token。下面的六个分店授权操作均为 POST /Admin/SubbranchAuthorizeRequest/ 加同名方法，application/x-www-form-urlencoded。Admin 的 SubbranchAuthorizeRequestAction 对应 Java SubbranchAuthorizeController 和 SubbranchAuthorizeService。Mock 在 packages/mocks/src/authority.ts，MSW 与离线分发器先验会话与权限。演示账号另用本地身份标识，不送入真实请求。

| 原页面及 JS → PHP 方法与数据                                                                                                      | Java 请求与结果                                                                                                                                                                                                                                                                  | 新版请求、Mock、验收                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin/Enterprise_main.html 的三级导航 → EnterpriseAction::main。仅本企业服务。旧模板用 controller 和 action 跳转                  | GET /Admin/Enterprise/main → EnterpriseController.main → EnterpriseService.main。t_servicenav 与 t_enterpriseservice 按企业、日期、删除和临时关闭状态筛选，father_id 从 -1 开始。data.menus 和 servicenavlist 同树，另有 allcuscount、todaycuscount、couponcount。非商户无权访问 | 工作台 ServiceMenu.vue → services，展示已授权服务树和当日统计。Java 未给旧 controller，只有已核对的 action 且当前账号菜单可见才能跳转。比较人工增补与收回订单的演示账号           |
| Admin/SubbranchAuthorize_subAuthorityView.html 页面加载和搜索 → read、searchSubAuthority。旧视图 auth_subbranch 按企业查账号      | read 或 searchSubAuthority 表单 page、rows、sort、order，搜索另带 searchcondition、searchcontent。t_subbranchauth 关联 t_subbranch，返回 total、rows，auth_time 是日期时间文本，无密码。非法字段或页码 400                                                                       | Authority.vue → page，按分店名、账号检索。检查只有本企业的授权编号、门店、账号、状态与时间可见                                                                                    |
| SubbranchAuthorize_addAuthority.html 选店后保存 → SubbranchAuthorizeAction::addAuthority 取本企业分店，addAuthorityConfirm 写授权 | 沿用 v12 的 readSubbranches 选择门店。提交 cus、aac、apa、iop，aid 由 Java 生成。事务锁定企业与门店，写 t_subbranchauth 和 wa_principal，成功 errCode 0、errMsg、auth_id，10004 门店已有授权，10005 账号占用                                                                     | save → authority。删除授权后同店可重建。测试同账号跨店被拒、同店重复申请被拒，关闭账号不影响地址和营业                                                                            |
| SubbranchAuthorize_editAuthority.html 编辑 → editAuthority、editAuthorityConfirm。旧 JS 必填密码并校验字母数字                    | aid、aac、iop，可选 apa。账号最多 50 字符。Java 按 8 至 72 个 UTF-8 字节处理新密码，已有主体可留空，历史无主体须设新密码。登录名、状态或密码改变更新 credential_version。冲突 10005，非法值 400                                                                                  | 不回显密码，留空保留。测试改名、密码字节上限与旧会话失效。Mock 只保留本地演示校验值，Java 密码处理与会话存储未联调                                                                |
| subAuthorityView 的 openAuth → isOpenAuthority 写 auth_open                                                                       | rowdata 为逗号分隔的授权编号，type 为 on 或 off。同步账号 enabled。编号不存在 404，历史账号不可开启 409。Java 单次最多 100 个编号                                                                                                                                                | change → authority，保留原 JS 拒绝混合状态的校验。原文案写最多十条，实际判断大于等于十即拒绝，当前界面按原行为明确最多九条。Mock 先校验全批后变更，验证不存在的编号不导致部分成功 |
| 列表确认删除 → deleteAuthority，原先逻辑删除授权                                                                                  | rowdata，Java 同步撤销主体、使凭据失效，成功 errCode 0。门店档案保留                                                                                                                                                                                                             | change → authority，验证撤销后列表消失、门店仍可选、原会话不能复用                                                                                                                |

## 已核查但未实现的部分

- SuperAdmin/EnterpriseAuth_enterpriseView.html 和 EnterpriseAuth_addEnterpriseInfo.html → EnterpriseAuthAction::addAuthConfirm、putOffEnterpriseService。开通时从 standardservice 分配服务，续期调整企业与服务期限。Java EnterpriseAuthController → EnterpriseAuthService 要求 PLATFORM，续期还需 Idempotency-Key。商户和分店都不能操作。本版没有开通或收费功能。
- Admin/SubbranchAuthorizeAction::showServicenav、serviceAuthConfirm 有历史企业开户写入，不能当成分店授权开关。逐项人工分配的写接口待核。套餐和增减项仍用既有虚构场景，不宣称正式套餐包含哪些内容。
- 企业服务树只覆盖商品列表、订单列表、邮费模板、分店档案和分店授权五个已映射动作。旧登录与侧栏仍用原有模拟会话和菜单，不能以本次服务查询代表全站 SSO 或全部动态菜单已接通。不同套餐的辅助演示身份单独保留，不计作同一门店新增的授权。新建档门店可维护账号，未配置演示库存和权限时不开放后台登录。
- 演示按已有账号校验重名，未模拟完整顾客账号库、历史缺失登录主体、真实数据库锁与跨实例会话。角色和分店账号的真实联调待后端环境。停复业只控制门店营业，关闭账号只控制对应账号。

## 复验与恢复

tests/authority.test.ts 对读后端用例，再经 Axios 实际编码、OpenAPI 和 Mock 验成功与失败。tests/authority.spec.ts 在同源云总店与分店验证授权开关、重登录、重名、删除与重建。scripts/test-directory.mjs 在断网演示中检查账号入口。演示账本沿用旧数据并写入 v13 新存储。

汇总时在 v10 原 migration-index.json、build.py、progress-v10.json 与 v11、v12 增量之后，按本版 PR 单版提交号更新 Admin.Enterprise_main、Admin.SubbranchAuthorize_subAuthorityView、Admin.SubbranchAuthorize_addAuthority、Admin.SubbranchAuthorize_editAuthority 为部分覆盖。Subbranch.Service_index 和平台授权独立保留。

本版 pnpm test 165 项、pnpm build 含类型检查、Playwright 单进程专项 15 项（authority、directory、access、console、postage、wemall）、pnpm build:api、pnpm build:demo、pnpm test:demo 断网三端联动与目录、Prettier 均通过。演示包仍有体积提示。上述为静态校验与模拟验收。
