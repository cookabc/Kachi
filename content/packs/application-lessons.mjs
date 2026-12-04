// Original practice cases. All issuers, quotes, amounts, and rates are hypothetical.
function material(title, story) {
  return { title, story };
}

function text(stem, why, options, story) {
  return { stem, why, options, story };
}

function scenario(terms, answer, zh, en) {
  return { type: "scenario", terms, answer, zh, en };
}

function reading(terms, answer, zh, en) {
  return { type: "audit", terms, answer, zh, en };
}

function check(terms, answer, zh, en) {
  return { type: "truefalse", terms, answer, zh, en };
}

export const APPLICATION_LESSONS = {
  "investing-basics": [
    {
      id: "u6-total-return", unit: 6,
      zh: material("总回报与复利", "教学算例：投入 100 元，期末市值 106 元，另收到 4 元现金分红。忽略费用和税费，总回报是（106＋4－100）÷ 100＝10%。若 110 元全部继续投资，下一年再涨 10%，期末就是 121 元。"),
      en: material("Total return and compounding", "Worked example: An investment costs $100, ends the year worth $106, and pays $4 in cash. Ignoring costs and taxes, its total return is ($106 + $4 − $100) ÷ $100 = 10%. Leave all $110 invested and a further 10% gain takes it to $121."),
      questions: [
        scenario(["stock"], 1,
          text("按算例，第一年每 100 元投入赚了多少？", "市值增加 6 元，再加现金分红 4 元，共赚 10 元。", ["6 元", "10 元", "4 元", "110 元"]),
          text("How much did the investment earn in the first year?", "The $6 price gain and $4 cash payment add up to $10.", ["$6", "$10", "$4", "$110"])),
        reading(["stock"], 2,
          text("两年累计回报率是多少？", "200 × 1.05²＝220.50 元。以 200 元为基准，累计回报率为 10.25%。", ["5%", "10%", "10.25%", "21%"], "新情境：投入 200 元，连续两年每年回报 5%，每年收益全部留在投资里。"),
          text("What is the cumulative two-year return?", "$200 × 1.05² = $220.50, which is a gain of 10.25% on the original $200.", ["5%", "10%", "10.25%", "21%"], "New case: You invest $200 and earn 5% in each of two years. All gains stay invested.")),
        check(["stock"], false,
          text("先上涨 20%，再下跌 20%，最终回到起点。", "100 × 1.20 × 0.80＝96 元，最终比起点低 4%。"),
          text("A 20% gain followed by a 20% loss brings the investment back to its starting value.", "$100 × 1.20 × 0.80 = $96, which is 4% below the starting value.")),
      ],
    },
    {
      id: "u6-net-real-return", unit: 6,
      zh: material("费用与实际回报", "教学算例：100 元投资期末在扣费前值 108 元。期末扣 3 元费用，剩 105 元，名义净回报率为 5%。同期物价上涨 2%，购买力的回报为 1.05 ÷ 1.02－1，约为 2.94%。算例忽略税费。"),
      en: material("Fees and inflation-adjusted returns", "Worked example: A $100 investment is worth $108 before costs at year-end. A $3 fee leaves $105, a 5% nominal net return. If prices rose 2%, the gain in purchasing power is 1.05 ÷ 1.02 − 1, about 2.94%. Ignore taxes."),
      questions: [
        scenario(["expense ratio"], 0,
          text("按算例，哪一个数字可以用来计算扣费后的实际回报？", "先以扣费后的金额计算名义净回报，再按物价涨幅折算购买力。", ["扣费后的 105 元", "扣费前的 108 元", "3 元费用", "初始投入的 100 元"]),
          text("Which closing value should you use to calculate the real return after fees?", "Use the net ending value first, then adjust its growth for inflation.", ["$105 after fees", "$108 before fees", "The $3 fee", "The $100 starting value"])),
        reading(["expense ratio"], 2,
          text("扣费后的实际回报率最接近多少？", "扣费后期末价值为 208 元，名义净回报率为 4%。实际净回报率是 1.04 ÷ 1.03－1，约为 0.97%。", ["6%", "4%", "0.97%", "−1.00%"], "新情境：200 元投资期末扣费前为 212 元，期末扣 4 元费用。同期物价涨 3%，忽略税费。"),
          text("What is the approximate real net return?", "The net ending value is $208, a 4% nominal gain. The real net return is 1.04 ÷ 1.03 − 1, about 0.97%.", ["6%", "4%", "0.97%", "−1.00%"], "New case: A $200 investment ends at $212 before a $4 closing fee. Inflation is 3%. Ignore taxes.")),
        check(["expense ratio"], true,
          text("若收益报告已扣同一笔基金费用，核算净回报时应避免重复扣减。", "先检查报告所用的费用口径。已计入的费用只扣一次。"),
          text("If the reported return already includes the fund fee, avoid subtracting that fee again.", "Check which costs the report includes. Count each fee once.")),
      ],
    },
    {
      id: "u6-drawdown", unit: 6,
      zh: material("波动与回撤", "教学算例：账户依次值 100、125、100、115 元。回撤从此前最高点算起，125 元跌到 100 元的回撤幅度为 20%。最后账户仍比初始高 15%。波动反映收益起伏，回撤描述从高点跌了多少。"),
      en: material("Volatility and drawdown", "Worked example: An account is worth $100, $125, $100, then $115. Drawdown uses the previous peak: the fall from $125 to $100 is 20%. The account still ends 15% above its initial value. Volatility describes how much returns vary; drawdown describes a decline from a peak."),
      questions: [
        scenario(["stock fund"], 0,
          text("计算 125 元跌到 100 元的回撤时，分母是多少？", "回撤的分母是当时的历史高点 125 元。", ["125 元", "100 元", "115 元", "25 元"]),
          text("What is the denominator for the drawdown from $125 to $100?", "Use the prior peak of $125 as the denominator.", ["$125", "$100", "$115", "$25"])),
        reading(["stock fund"], 1,
          text("这段记录中，最大回撤是多大？", "从 160 元跌到 112 元，跌去 48 元。48 ÷ 160＝30%，大于后续任何跌幅。", ["20%", "30%", "48%", "60%"], "新情境：基金净值依次为 100、160、112、128 元。"),
          text("What is the maximum drawdown in this series?", "The fall from $160 to $112 is $48. Dividing by the $160 peak gives 30%, the largest decline shown.", ["20%", "30%", "48%", "60%"], "New case: Fund values are $100, $160, $112, then $128.")),
        check(["stock fund"], false,
          text("两个基金只要期初和期末价值相同，中间的最大回撤就必定相同。", "最大回撤取决于期间的高点和之后的低点。期初和期末无法说明整个价格路径。"),
          text("Two funds that start and end at the same values must have the same maximum drawdown.", "Maximum drawdown depends on the peaks and later troughs along each path.")),
      ],
    },
    {
      id: "u6-asset-allocation", unit: 6,
      zh: material("投资期限与资产配置", "教学算例：一个组合将 60% 投入股票基金、40% 投入债券基金。期间股票基金跌 20%，债券基金涨 5%，不交易且忽略费用，组合回报为 60% ×（−20%）＋ 40% × 5%＝−10%。不同持仓可能降低对单一风险的依赖，组合仍可能亏损。"),
      en: material("Investment horizon and asset allocation", "Worked example: A portfolio starts 60% in a stock fund and 40% in a bond fund. Stocks fall 20% and bonds gain 5%. With no trades or costs, the portfolio return is 60% × (−20%) + 40% × 5% = −10%. Diversification reduces dependence on a single exposure. Losses remain possible."),
      questions: [
        scenario(["stock fund", "bond fund"], 0,
          text("假设半年后必须付学费，另一笔钱十年后才计划使用。评估学费资金时先看什么？", "先明确何时需要用钱、能否及时变现，以及在此之前是否承担得起本金下跌。", ["用钱日期、资金可用性和本金波动", "哪只基金去年涨得最多", "哪只基金的简称最短", "哪只基金份额价格最高"]),
          text("Tuition is due in six months, and a separate goal is ten years away. What should you assess first for the tuition money?", "Start with the payment date, access to the money, and whether a loss before that date would be affordable.", ["The deadline, access to cash, and risk of loss", "Which fund gained the most last year", "Which fund has the shortest ticker", "Which fund has the highest share price"])),
        reading(["stock fund", "bond fund"], 1,
          text("组合的这段持有期回报是多少？", "25% ×（−12%）＋ 75% × 4%＝−3%＋3%＝0%。", ["−8%", "0%", "4%", "12%"], "新情境：组合期初有 25% 的股票基金、75% 的债券基金，期间各自回报为 −12% 和 4%。忽略费用，中途无交易。"),
          text("What is the portfolio's return over the period?", "25% × (−12%) + 75% × 4% = −3% + 3% = 0%.", ["−8%", "0%", "4%", "12%"], "New case: A portfolio starts 25% in a stock fund and 75% in a bond fund. Their returns are −12% and 4%. Ignore costs; there are no trades.")),
        check(["stock fund", "bond fund"], false,
          text("持有两只跟踪同一股票指数的基金，通常就能把股票风险和债券风险分散开。", "两只基金仍然跟踪相同股票，风险暴露可能高度重叠。判断分散程度要看底层持仓。"),
          text("Buying two funds that track the same stock index generally diversifies the portfolio across stocks and bonds.", "Both funds still follow the same stocks. Look through the holdings to see which risks the portfolio actually bears.")),
      ],
    },
  ],
  "t2-company-earnings": [
    {
      id: "u7-case-earnings", unit: 7,
      zh: material("案例：利润增长，现金跟上了吗？", "虚构财报，金额单位为百万元；括号内为去年同期。\n损益表：营收 120（100），净利润 12（10）。\n现金流量表：经营现金流 8（14），资本开支 5（4）。\n资产负债表：期末现金 18（20），有息债务 40（32）。\n管理层把全年营收指引从 480–500 下调至 460–480。"),
      en: material("Case: Did cash keep up with earnings?", "Fictional earnings release. All amounts in millions, with prior-year comparatives in parentheses.\nIncome statement: revenue 120 (100); net income 12 (10).\nCash flow statement: operating cash flow 8 (14); capex 5 (4).\nBalance sheet: closing cash 18 (20); interest-bearing debt 40 (32).\nManagement cuts full-year revenue guidance from 480–500 to 460–480."),
      questions: [
        scenario(["revenue", "earnings"], 2,
          text("本季度净利润是多少？", "损益表显示本期净利润为 12，括号内的 10 是去年同期。", ["8", "10", "12", "18"]),
          text("What is net income for the current quarter?", "The income statement gives 12. The figure in parentheses, 10, is the prior-year result.", ["8", "10", "12", "18"])),
        reading(["free cash flow", "capex", "net debt"], 1,
          text("若自由现金流＝经营现金流－资本开支，净负债＝有息债务－现金，本期两项各是多少？", "自由现金流是 8－5＝3，净负债是 40－18＝22。去年同期各为 10 和 12。", ["自由现金流 8，净负债 22", "自由现金流 3，净负债 22", "自由现金流 3，净负债 40", "自由现金流 10，净负债 12"]),
          text("Using operating cash flow less capex and interest-bearing debt less cash, what are current free cash flow and net debt?", "Free cash flow is 8 − 5 = 3 and net debt is 40 − 18 = 22. The comparatives were 10 and 12.", ["Free cash flow 8; net debt 22", "Free cash flow 3; net debt 22", "Free cash flow 3; net debt 40", "Free cash flow 10; net debt 12"])),
        check(["earnings", "guidance", "free cash flow"], false,
          text("本期利润和自由现金流都同比增加，管理层也上调了全年营收指引。", "利润从 10 升至 12，自由现金流从 10 降至 3，管理层同时下调了营收指引。三个信号应分开读。"),
          text("Net income and free cash flow both rose year over year, and management raised revenue guidance.", "Net income rose from 10 to 12, free cash flow fell from 10 to 3, and management lowered guidance. Read those three signals separately.")),
      ],
    },
  ],
  "t3-bonds-rates": [
    {
      id: "u7-case-bond", unit: 7,
      zh: material("案例：同一只债券的三种收益率", "虚构债券报价，金额单位为元。\n面值 1,000，剩余两年，每年付息一次，票面利率 4%。\n刚付完本期票息，当前成交价 960。假设按约定付息并在到期时按面值还本，忽略税费。"),
      en: material("Case: Three rates on one bond", "Fictional bond quote; amounts in dollars.\nFace value $1,000; two years remaining; a 4% coupon paid annually.\nThe bond has just paid a coupon and trades at $960. Assume all payments occur as scheduled and face value is repaid at maturity. Ignore taxes and fees."),
      questions: [
        scenario(["coupon", "principal"], 0,
          text("每年付多少票息？", "按面值算票息，1,000 × 4%＝40 元。成交价变动不改变这只固定利率债券的现金票息。", ["40 元", "38.40 元", "4 元", "960 元"]),
          text("How much coupon cash does the bond pay each year?", "Apply the 4% coupon rate to the $1,000 face value. The trading price does not change this fixed coupon payment.", ["$40", "$38.40", "$4", "$960"])),
        reading(["yield", "price", "maturity"], 2,
          text("哪一项最接近当期收益率？", "当期收益率是年度票息 ÷ 成交价，即 40 ÷ 960，约等于 4.17%。", ["3.84%", "4.00%", "4.17%", "6.19%"]),
          text("Which value is closest to current yield?", "Current yield is the annual coupon divided by the price: $40 ÷ $960 ≈ 4.17%.", ["3.84%", "4.00%", "4.17%", "6.19%"])),
        check(["yield", "coupon", "maturity"], true,
          text("在这些假设下，到期收益率高于当期收益率，因为到期还本额也高于买入价。", "到期收益率对两笔未来现金流折现：一年后 40 元，两年后 1,040 元。在 960 元的价格下，解得约 6.19%，高于 4.17%。"),
          text("Under these assumptions, yield to maturity is higher than current yield because repayment at maturity exceeds the purchase price.", "Discount $40 in one year and $1,040 in two years to the $960 price. The implied annual rate is about 6.19%, above the 4.17% current yield.")),
      ],
    },
  ],
  "t4-forex-macro": [
    {
      id: "u7-case-fx", unit: 7,
      zh: material("案例：汇率上升，谁升值了？", "虚构外汇简报：EUR/USD 昨收 1.0800，今收 1.1000。这个报价以 USD 为单位，表示 1 EUR 值多少 USD。同期欧元区央行维持利率不变，并暗示可能更晚降息。假设换汇不收费用。"),
      en: material("Case: Which currency strengthened?", "Fictional FX brief: EUR/USD closed at 1.0800 yesterday and 1.1000 today. The quote gives US dollars per euro. The euro-area central bank held its policy rate steady and signaled that cuts might come later. Ignore conversion fees."),
      questions: [
        scenario(["exchange rate", "euro"], 2,
          text("今天买 100 EUR 需要多少 USD？", "用 100 EUR 乘以每欧元 1.1000 USD，得到 110 USD。", ["90.91 USD", "108 USD", "110 USD", "118 USD"]),
          text("How many US dollars buy €100 at today's close?", "Multiply €100 by $1.1000 per euro to get $110.", ["$90.91", "$108", "$110", "$118"])),
        reading(["appreciate", "depreciate", "exchange rate"], 1,
          text("哪项正确描述了这次变动？", "1 EUR 能换到更多 USD，欧元兑美元升值，涨幅约为（1.10 ÷ 1.08－1）＝1.85%。美元兑欧元贬值。", ["美元兑欧元升值约 1.85%", "欧元兑美元升值约 1.85%", "欧元兑美元贬值约 1.85%", "欧元兑美元升值 0.02%"]),
          text("Which statement correctly describes the move?", "A euro buys more dollars, so it gained about 1.85%: 1.10 ÷ 1.08 − 1. The dollar weakened against the euro.", ["The dollar gained about 1.85% against the euro", "The euro gained about 1.85% against the dollar", "The euro fell about 1.85% against the dollar", "The euro gained 0.02% against the dollar"])),
        check(["central bank", "rate cut", "exchange rate"], false,
          text("简报已经证明央行表态是当天汇率变动的唯一原因。", "简报记录了同一天的汇价和政策信号。它没有比较其他消息，也没有提供足够证据把全部变动归因于央行。"),
          text("The brief proves that the central-bank signal was the sole cause of the currency move.", "The brief records the price move and the policy signal. It provides too little evidence to attribute the entire move to that one factor.")),
      ],
    },
  ],
};
