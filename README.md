# 直播聚合

单管理员的独立 Cloudflare Workers 站点。管理页保存在 public，直播来源保存在一个 SQLite Durable Object 内。不要将整个项目作为纯静态站上传。与 TVBox 配置助手分开部署。

## 部署

1. 解压，进入含 wrangler.jsonc 的目录，使用 Node.js 22.17 或更高版本。默认 Worker 名为 tvlive，如有同名服务请先修改 name。
2. 在终端执行以下命令。部署时 Wrangler 按配置创建 Durable Object 和限流绑定。首次配置完成前 API 拒绝访问。

    npx wrangler@4 login
    npx wrangler@4 deploy
    npx wrangler@4 secret put DATA_KEY
    npx wrangler@4 secret put ADMIN_PASSWORD

也可以通过 Cloudflare Workers Builds 连接独立仓库，用 npx wrangler@4 deploy 部署。在 Workers 的「设置 → 变量和机密」新增两个 Secret，保存并部署。不要把秘密写入普通变量、仓库、截图或聊天。

- DATA_KEY 用密码管理器生成独立的 64 位随机十六进制字符串，并安全备份。切勿随意更改，丢失后将无法解密已有数据。密钥备份无法代替数据备份，另请安全保存原始订阅。
- ADMIN_USERNAME 可选。在 Workers 设置中添加同名变量或机密，或运行 npx wrangler@4 secret put ADMIN_USERNAME。未设置或仅含空格时默认使用 admin。账号区分大小写，忽略首尾空格。修改账号后请重新登录，原有数据和订阅地址不变。
- ADMIN_PASSWORD 是管理员的登录密码，只要求非空且不能与 DATA_KEY 相同。推荐使用密码管理器生成独立的随机密码。重置该 Secret 即可令旧会话失效，不需要改 DATA_KEY。
- 首次在 HTTPS 部署地址登录，输入设置的账号和密码。新登录会使之前的会话失效，1 小时后过期。可用 Cloudflare Access 进一步保护管理页和 /api/*，注意给 /s/* 单独放行，否则电视会收到登录页。
- 日志或分析服务可能记录 URL。不要记录 /s/* 的路径、请求正文、Cookie 或密钥。本项目关闭 Workers Observability，不会自行打印这些数据。请检查账户级日志及外部代理配置。

## 使用

1. 登录后添加授权使用的 HTTPS 列表，支持 M3U、TXT、内嵌 groups 的 JSON。批量导入可用每行“名称,网址”或含有外部直播列表的 TVBox lives 配置。最多 16 个来源，每份最多 3 MB，读取前 5000 条可用记录。只支持标准端口的公开域名直链，最多跟随三次同源 HTTPS 跳转，不跨域转发凭据。请勿配置私网绑定。
2. 每个源可指定 UA、Referer、Origin、Cookie、Authorization、Accept、Accept-Language 或 X- 开头的请求头。只发给明确指定的上游，不传给其他播放域名。UA 同时写入支持的播放列表。只使用可信来源，注意有些频道 URL 本身可能包含授权信息。
3. 刷新频道检查读取情况。按频道名合并、去重，沿用首个分组；同名不同 UA 分成带序号的频道。保留 M3U 自带的台标和 tvg-id，可填 XMLTV 网址让客户端匹配。没有测试播放流或自动抓取第三方台标。单源失败会跳过，全部失败返回 HTTP 502。
4. 选择格式并复制订阅地址。仅看直播使用 TVBox 完整配置；已有点播配置时用分组 JSON 或 M3U 地址添加为一个直播源。TXT 不含 UA 和节目表。客户端兼容性有差异。订阅按每次访问实时更新，刷新时间由电视客户端决定。原始订阅凭据失效后需更新来源。
5. 订阅是只读持有者链接，不要求管理员登录。拿到链接的人都能读取列表和频道地址。旧链接泄露时点击更换链接或停用订阅。旧链接不能再向本站取新列表，已经下载的内容无法收回。

## 数据边界

来源地址、请求头、节目表地址和订阅令牌一起使用 AES-GCM 加密后存储。会话只存校验值与过期时间。管理端登录后能够读取配置明文，Worker 运行时必须能解密数据才能请求源站。请保护 Cloudflare 账号、部署权限和管理员设备，建议开启多因素认证。仅供个人使用，无注册、多用户隔离或端到端加密。

## 自测

运行 node test.mjs。脚本使用虚构账号、内存存储和模拟来源，不连接真实订阅。
