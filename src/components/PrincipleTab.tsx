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

      <h2>七、已知边界</h2>
      <ul>
        <li>只解析标准结构。变量改名能自动识别，但语句被删改、payload 被裁剪时只给结构提示；</li>
        <li>
          原始编码器对 U+0080–U+0FFF 会生成 <span className="inline-code">\ua0</span> 这类少写前导零的转义，
          密文在真实浏览器里会语法报错——这里会标注并按原意补零还原；
        </li>
        <li>DEL(0x7f) 与部分 C0 控制字符会被原样写进字符串，同样语法报错；</li>
        <li>不处理“回文版”（palindrome）变体。</li>
      </ul>
      <p className="dim" style={{ fontSize: 12 }}>
        仅供学习 JavaScript 编码与逆向原理，请勿用于未授权场景。
      </p>
    </div>
  )
}
