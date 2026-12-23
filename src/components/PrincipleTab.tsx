export function PrincipleTab() {
  return (
    <div className="prose">
      <p>
        jjencode 不是加密，而是只用极少数符号写成的 <strong>编码</strong>。密文里几乎看不到数字、
        关键字，也不出现函数名——一切从 16 个属性名和几个现成字符串里拼出来。它由 utisam 公开
        （<a href="https://utf-8.jp/public/jjencode.html" target="_blank" rel="noreferrer">原页</a>），
        常和 aaencode 一起作为 JS 混淆的入门标本。
      </p>

      <h2>一、整条密文只有 6 步</h2>
      <pre>{`$=~[];                                    // 1. 变量变成 -1
$={___:++$,$$$$:(![]+"")[$],…};           // 2. 造出 16 格字典
$.$_=(…)+…;                               // 3. 拼出 "constructor"
$.$$=$.$+(…)+…;                           // 4. 拼出 "return"
$.$=($.___)[$.$_][$.$_];                  // 5. 拿到 Function
$.$($.$($.$$+"\\""+payload+"\\"")())();    // 6. 两次 Function 调用`}</pre>

      <h2>二、16 格字典</h2>
      <p>
        字典键名只由 <span className="inline-code">$</span> 与 <span className="inline-code">_</span> 组成：
        <span className="inline-code">___</span>、<span className="inline-code">__$</span>、…、
        <span className="inline-code">$$$$</span>，一共 16 个，正好对应 <strong>0–f</strong> 十六个数字位。
        值有两种来源：
      </p>
      <p>
        <strong>数字槽 0–9</strong> 靠“边自增边取值”。每写一个 <span className="inline-code">++$</span>
        全局变量就加一，于是 <span className="inline-code">___:++$</span> 得 0，
        <span className="inline-code">__$:++$</span> 得 1，一路排到 9。
      </p>
      <p>
        <strong>字母槽 a–f</strong> 从现成字符串里按下标取：
        <span className="inline-code">(![]+"")</span> 是 <span className="inline-code">"false"</span>，
        <span className="inline-code">({}+"")</span> 是 <span className="inline-code">"[object Object]"</span>，
        <span className="inline-code">(!""+"")</span> 是 <span className="inline-code">"true"</span>。
      </p>

      <h2>三、拼出 constructor 与 return</h2>
      <p>
        用同样的“字符串下标”手法一位位拼出 <span className="inline-code">"constructor"</span>，
        过程中顺手把 o、t、u、r 留在 <span className="inline-code">$._$</span>、
        <span className="inline-code">$.__</span>、<span className="inline-code">$._</span> 里备用。
        再拼出 <span className="inline-code">"return"</span>，payload 里出现频率最高的几个字母就这样现成了。
      </p>

      <h2>四、拿到 Function</h2>
      <p>
        数字 0 的 <span className="inline-code">constructor</span> 是 Number，Number 的
        <span className="inline-code">constructor</span> 是 Function。所以
        <span className="inline-code">(0).constructor.constructor</span> 就是 Function——整个结构里
        一个关键字都没出现。
      </p>

      <h2>五、payload：每个字符一段表达式</h2>
      <ul>
        <li><strong>0–9、a–f</strong>：直接查字典，<span className="inline-code">$.$_$_</span> 就是 "a"；</li>
        <li><strong>l / o / t / u</strong>：复用前面留下的单字母；</li>
        <li><strong>其它 ASCII</strong>：写成八进制转义 <span className="inline-code">\141</span>，每位数字查字典；</li>
        <li><strong>非 ASCII</strong>：写成 <span className="inline-code">\uXXXX</span>，每位十六进制数字查字典；</li>
        <li><strong>标点</strong>：原样留在字符串里。</li>
      </ul>
      <p>
        所有片段用 <span className="inline-code">+</span> 拼成 <span className="inline-code">"\141\142"</span>
        这样的转义串，第一次 <span className="inline-code">Function("return\"…\"")</span> 只把它求值成字符串，
        第二次 <span className="inline-code">Function(源码)()</span> 才真正执行。
      </p>

      <h2>六、这个工具为什么不执行密文</h2>
      <p>
        浏览器里直接 <span className="inline-code">eval</span> 密文最省事，但那等于执行来路不明的代码。
        这里的做法是：用 acorn 解析成 AST；用受限求值器重放字典、constructor、return、payload 这些
        <strong>纯算术与字符串</strong>表达式；一遇到函数调用、循环、new、函数字面量就停手并报“这不是标准
        jjencode”；最后把 payload 当成字符串字面量按 JS 转义规则解析出源码。
      </p>
      <p>于是整个页面不需要后端，打开它也不会执行任何密文。</p>

      <h2>七、原编码器会失真，但原因不是“控制字符”</h2>
      <p>
        参考编码器给每个字符写一段转义，片段之间用 <span className="inline-code">+</span> 连接，
        拼成 <span className="inline-code">return"…"</span> 里的字面量内容。转义的<strong>位数不固定</strong>，
        所以相邻字符会互相影响：
      </p>
      <ul>
        <li>
          <strong>八进制被并位</strong>：<span className="inline-code">\11</span>（制表符）后面紧跟一个八进制数字，
          会被读成 <span className="inline-code">\110</span>，也就是 <span className="inline-code">"H"</span>。
          制表符本身没问题，出问题的是它后面那位数字；
        </li>
        <li>
          <strong>少写前导零</strong>：U+0080–U+0FFF 会写成 <span className="inline-code">\ua0</span>、
          <span className="inline-code">\u800</span>。后面若紧跟十六进制数字（<span className="inline-code">\u800b</span>
          → U+800B「耋」）就静默变成别的字符；否则浏览器直接报
          <span className="inline-code">Invalid Unicode escape sequence</span>；
        </li>
        <li>
          <strong>DEL 与 C0 本身无害</strong>：DEL(0x7f) 走“原样保留”分支，其余 C0 走八进制转义，
          单独出现时都能正确还原——这版工具原来把它们标成“语法错误”，是错的；
        </li>
      </ul>
      <p>
        上面每条都能在「加密」页的<strong>往返校验</strong>里看到实证：它把密文解码回来、逐字符比对输入，
        再用 acorn 解析内层 <span className="inline-code">return"…"</span>，报告真实浏览器会不会报错。
        全程不执行任何密文。
      </p>

      <h2>八、已知边界</h2>
      <ul>
        <li>只解析标准结构。变量改名能自动识别，但语句被删改、payload 被裁剪时只给结构提示；</li>
        <li>解码器按浏览器真实语义解析转义（并位、补零都会照做），所以能和真实执行结果对齐；</li>
        <li>不处理“回文版”（palindrome）变体。</li>
      </ul>
      <p className="dim" style={{ fontSize: 12 }}>
        仅供学习 JavaScript 编码与逆向原理，请勿用于未授权场景。
      </p>
    </div>
  )
}
