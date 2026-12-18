export const PAGE_TEXT = `The Federal Reserve raised the federfunds rate by 25 basis points to fight inflation.
Analysts expect quantitative tightening to continue, which reduces liquidity in bond markets.
Mortgage borrowers with an adjustable-rate mortgage (ARM) will see higher payments, while
banks may tighten their underwriting standards. Some economists warn of stagflation if growth slows.
The yield curve remains inverted, a signal many traders watch closely.`;

export function goodReply() {
  return {
    page_topic: "US interest rates rising and what it means for borrowers",
    reading_level: 12,
    terms: [
      { term: "basis points", plain_meaning: "A tiny unit for interest rates; 100 of them make one percent.", category: "financial", difficulty: 3 },
      { term: "quantitative tightening", plain_meaning: "When the central bank shrinks the money it pumped into the economy, making money harder to get.", category: "financial", difficulty: 4 },
      { term: "ARM", plain_meaning: "A home loan whose interest rate can go up or down over time.", category: "acronym", difficulty: 3 },
      { term: "stagflation", plain_meaning: "When prices keep rising but the economy stops growing and jobs are scarce.", category: "financial", difficulty: 4 },
    ],
  };
}
