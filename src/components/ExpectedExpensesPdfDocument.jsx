import React from 'react';
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import {
  BrandRow, BrandRule, BronzeMotif, ContinuedTag, Footer, PDF_COLOR, PDF_FONT, PreparedForBlock,
  SummaryCard, ensurePdfFontsRegistered, formatDisplayDate, pdfBaseStyles, sanitizePdfText, TitleBlock,
} from './pdfTheme';
import { formatMoney } from './budgetCatalogUtils';
import { formatAmount, formatAmountTwoDecimals, IncludedServicesTable, PaymentScheduleTable } from './BudgetPdfDocument';
import { buildCaseTitle, buildPayerName } from './invoiceCatalogUtils';
import {
  computeMilestoneAmountDue,
  computeMilestoneSubtotal,
  listScheduledRowIncludedServices,
  resolveMilestoneServiceRows,
  resolvePackageOverviewRows,
  splitScheduledRows,
  summarizeMilestones,
} from './expectedExpensesUtils';

ensurePdfFontsRegistered();

const formatPercentValue = percent => (Number.isInteger(percent) ? String(percent) : String(Math.round(percent * 100) / 100));

const styles = StyleSheet.create({
  page: pdfBaseStyles.page,
  sectionTitle: pdfBaseStyles.sectionTitle,
  sectionNote: pdfBaseStyles.sectionNote,
  forecastNotice: {
    fontFamily: PDF_FONT.body,
    fontWeight: 600,
    fontSize: 10,
    color: PDF_COLOR.bronzeDeep,
    marginBottom: 22,
  },
  // No divider above this heading anymore (design-tasks-13 §2 dropped the hairline seam) - the
  // marginTop alone separates it from the payment-schedule table above, now that that table
  // always opens its own fresh page. marginTop moved out to the Batch 12 §1 spacing prop (applied
  // inline at the usage site) so the admin can tune it; this default (22) is unchanged when the
  // Builder's Spacing panel is untouched.
  paymentsHeading: {
    ...pdfBaseStyles.sectionTitle,
    marginBottom: 12,
  },
  // marginBottom (the gap between consecutive Payment blocks) moved out to the Batch 12 §1 spacing
  // prop, same as paymentsHeading above.
  paymentBlock: {
    borderWidth: 1,
    borderColor: PDF_COLOR.docLine,
    borderStyle: 'solid',
    borderRadius: 6,
    padding: 10,
  },
  paymentHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 4,
  },
  paymentTitle: {
    fontFamily: PDF_FONT.display,
    fontWeight: 600,
    fontSize: 11.5,
    color: PDF_COLOR.docInk,
  },
  additionalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  additionalName: {
    flex: 1,
    fontFamily: PDF_FONT.body,
    fontSize: 8.5,
    color: PDF_COLOR.inkSoft,
    paddingRight: 10,
  },
  includedServiceLine: {
    fontFamily: PDF_FONT.body,
    fontSize: 8,
    color: PDF_COLOR.inkSoft,
    paddingLeft: 8,
    marginTop: 1,
  },
  // Опис послуги під назвою — той самий вигляд, що в розбивці PDF рахунка (breakdownDescription).
  additionalDescription: {
    fontFamily: PDF_FONT.body,
    fontSize: 7.5,
    lineHeight: 1.4,
    color: PDF_COLOR.inkSoft,
    marginTop: 1,
    marginBottom: 3,
    paddingRight: 90,
  },
  additionalPrice: {
    fontFamily: PDF_FONT.body,
    fontSize: 8.5,
    fontVariantNumeric: 'tabular-nums',
    color: PDF_COLOR.inkSoft,
  },
  refundNote: {
    fontFamily: PDF_FONT.body,
    fontSize: 8,
    lineHeight: 1.45,
    color: PDF_COLOR.inkSoft,
    marginTop: 14,
  },
  // Same background/rule/row tokens as pdfBaseStyles.totalCard (the Invoice's total-card), just
  // scaled down to fit inside a compact, repeated-per-milestone card instead of a whole-document one.
  paymentTotalCard: {
    backgroundColor: PDF_COLOR.totalCardBg,
    borderRadius: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginTop: 6,
  },
  paymentTotalAmount: {
    fontFamily: PDF_FONT.display,
    fontWeight: 600,
    fontSize: 16,
    color: PDF_COLOR.totalCardAmount,
  },
});

// One compact block per payment (spec §1.2): "Payment #N - {milestone title}" - a header line, the
// scheduled share of the programme fee as a "Scheduled payment" line with the amount right-aligned
// (design-tasks §3/§4: same style as every other service line, never "N% of programme fee"), then
// every other row (SM deposits, catalog add-ons, gifts) as the same plain line, and the milestone's
// own total. Never repeats the package name, included services, or payment schedule - those render
// exactly once, above, in the shared programme-overview block.
const PaymentBlock = ({ index, milestone, rows, currency, gap, catalogItemsById, priceContext }) => {
  const { scheduledRows, additionalRows } = splitScheduledRows(rows);
  const subtotal = computeMilestoneSubtotal(rows);
  const taxPercent = Number(milestone.taxPercent) || 0;
  const amountDue = computeMilestoneAmountDue(subtotal, taxPercent);
  return (
    <View style={[styles.paymentBlock, { marginBottom: gap }]} wrap={false}>
      <View style={styles.paymentHeaderRow}>
        <Text style={styles.paymentTitle}>{sanitizePdfText(`Payment #${index + 1} — ${milestone.title}`)}</Text>
      </View>
      {scheduledRows.map(row => (
        <View key={row.key} style={styles.additionalRow}>
          <Text style={styles.additionalName}>{sanitizePdfText('Scheduled payment')}</Text>
          <Text style={styles.additionalPrice}>{formatMoney(row.price, currency)}</Text>
        </View>
      ))}
      {scheduledRows.flatMap(row => listScheduledRowIncludedServices(row, catalogItemsById, priceContext)
        .map((name, serviceIndex) => (
          <Text key={`${row.key}-included-${serviceIndex}`} style={styles.includedServiceLine}>
            {sanitizePdfText(`• ${name}`)}
          </Text>
        )))}
      {additionalRows.map(row => (
        <View key={row.key}>
          <View style={styles.additionalRow}>
            <Text style={styles.additionalName}>{sanitizePdfText(row.name)}</Text>
            <Text style={styles.additionalPrice}>{row.priceLabel || formatMoney(row.price, currency)}</Text>
          </View>
          {row.description ? <Text style={styles.additionalDescription}>{sanitizePdfText(row.description)}</Text> : null}
        </View>
      ))}
      {/* Spec §3 fix: this used to show only the pre-tax subtotal, silently dropping the milestone's
          own tax rate - reuse the exact same total-card (label/amount/rule/rows) the Invoice uses so
          the figure a client sees here already matches the amount they'll later be billed. */}
      <View style={styles.paymentTotalCard}>
        <Text style={pdfBaseStyles.totalCardLabel}>Estimated total</Text>
        <Text style={styles.paymentTotalAmount}>{formatMoney(amountDue, currency)}</Text>
        <View style={pdfBaseStyles.totalCardRule} />
        <View style={pdfBaseStyles.totalCardRow}>
          <Text style={pdfBaseStyles.totalCardRowLabel}>Subtotal</Text>
          <Text style={pdfBaseStyles.totalCardRowValue}>{formatMoney(subtotal, currency)}</Text>
        </View>
        <View style={pdfBaseStyles.totalCardRow}>
          <Text style={pdfBaseStyles.totalCardRowLabel}>Tax</Text>
          <Text style={pdfBaseStyles.totalCardRowValue}>{`${formatPercentValue(taxPercent)}%`}</Text>
        </View>
      </View>
    </View>
  );
};

// One combined PDF for the whole case (spec §1.1): the full programme block - title block,
// "prepared exclusively for", coordinator line, programme summary, included services, payment
// schedule - rendered exactly once via the same table components BudgetPdfDocument uses (so the
// two documents can never drift apart), followed by a compact "Payment #N" block per milestone.
// Everything lives on one flowing, auto-paginating <Page>, so several compact payment blocks land
// on the same physical page instead of each getting its own.
const ExpectedExpensesPdfDocument = ({ plan, customers, catalogItemsById, priceContext, planDate, spacing = {} }) => {
  const caseTitle = buildCaseTitle(customers);
  // Batch 12 §1: admin-tunable gaps between blocks (Documents Builder Format panel's spacing
  // controls, lighter version). Each falls back to the exact value design-tasks tuned when the
  // Builder's Spacing panel is untouched.
  const aboveIncludedServicesGap = Number.isFinite(spacing.aboveIncludedServices) ? spacing.aboveIncludedServices : 26;
  const abovePaymentScheduleGap = Number.isFinite(spacing.abovePaymentSchedule) ? spacing.abovePaymentSchedule : 23;
  const abovePaymentsGap = Number.isFinite(spacing.abovePayments) ? spacing.abovePayments : 22;
  const betweenPaymentsGap = Number.isFinite(spacing.betweenPayments) ? spacing.betweenPayments : 10;
  const payerName = buildPayerName(customers);
  const dateLabel = formatDisplayDate(planDate instanceof Date ? planDate : new Date(planDate || Date.now()));
  const programmeName = plan?.packageSnapshot?.name || 'Programme';
  const listedPrice = Number(plan?.packageSnapshot?.listedPrice) || 0;
  const currency = plan?.packageSnapshot?.currency || 'EUR';
  const milestones = Array.isArray(plan?.milestones) ? plan.milestones : [];

  const overviewRows = resolvePackageOverviewRows(plan?.packageSnapshot?.children, catalogItemsById, priceContext);
  const includedRows = overviewRows.map(row => ({ id: row.id, name: row.name }));
  const packagesMeta = [{ id: 'programme', label: 'Programme', priceLabel: formatAmount(listedPrice) }];

  const milestoneRows = milestones.map(milestone => resolveMilestoneServiceRows(milestone, catalogItemsById, priceContext));
  const summary = summarizeMilestones(milestones, catalogItemsById, priceContext);
  const summaryColumns = [
    { id: 'programme', label: 'Programme', priceLabel: currency },
    { id: 'additional', label: 'Additional', priceLabel: currency },
    { id: 'tax', label: 'Tax', priceLabel: currency },
    { id: 'total', label: 'Total', priceLabel: currency },
  ];
  const usesSmAbbreviation = milestoneRows.some(rows => rows.some(row => /\bSM\b/.test(String(row.name || ''))))
    || overviewRows.some(row => /\bSM\b/.test(String(row.name || '')));
  // Only the auto-generated "share of the programme fee" row belongs in this schedule - it mirrors
  // the package's own payment schedule, whose column already sums to the whole programme fee
  // (Programme 46,000 above). Any other row (SM deposits, catalog add-ons, gifts, ...) is a one-off
  // extra that belongs solely in that milestone's own Payments block below, never folded into this
  // total - otherwise a milestone with an extra would show more than its actual scheduled share here.
  const milestoneScheduledAmounts = milestoneRows.map(rows => computeMilestoneSubtotal(splitScheduledRows(rows).scheduledRows));
  // Pre-formatted to two decimals (design-tasks-8 §9) so this schedule's amounts align on the
  // decimal exactly like the Invoice's tables.
  const scheduleRows = milestones.map((milestone, index) => ({
    title: milestone.title || `Payment ${index + 1}`,
    amounts: [formatAmountTwoDecimals(milestoneScheduledAmounts[index])],
  }));

  return (
    <Document title={`Expected expenses - ${caseTitle}`} subject="Expected expenses" creator="UKRCOM">
      <Page size="A4" style={styles.page} wrap>
        <BronzeMotif />
        <ContinuedTag label="Expected Expenses" />
        <BrandRow metaLines={[dateLabel, caseTitle]} />
        <BrandRule />
        <TitleBlock
          eyebrow="Programme schedule"
          title={programmeName}
          subtitle={`Total programme fee ${formatMoney(listedPrice, currency)}.`}
        />
        <PreparedForBlock clientName={payerName} />
        {/* Spec §1.4: a short, visible disclaimer under the title on every page of this document -
            in addition to, not instead of, the existing small-print note at the very end. */}
        <Text style={styles.forecastNotice}>
          {sanitizePdfText('This is a forecast, not an invoice — actual amounts are confirmed separately.')}
        </Text>

        <SummaryCard label="What this programme includes" text={plan?.packageSnapshot?.description} />

        {/* Included services first, then the payment schedule (design-tasks §4) - the schedule's
            own Total row is dropped too: the programme fee is already stated once in the title
            block and each column's header. */}
        {/* Compact two-per-row layout (design-tasks-4 §7) - the same variant the package Invoice's
            "Included in this package" uses, so the single-programme documents stay identical. */}
        <IncludedServicesTable
          compact
          includedRows={includedRows}
          title="Included in this programme"
          // SM у назвах рядків клієнт не мусить розшифровувати сам: перше вживання — саме ця таблиця.
          note={usesSmAbbreviation
            ? 'Every item below is already covered by the programme fee. SM - surrogate mother.'
            : 'Every item below is already covered by the programme fee.'}
          sectionStyle={{ marginTop: aboveIncludedServicesGap }}
        />

        {/* `light` (design-tasks-8 §1): single amount column, so no vertical divider before it -
            same treatment as the Invoice's Breakdown, keeping the two documents unified.
            `break` (design-tasks-13 §2): Payment schedule always opens its own fresh page rather
            than trailing under Included services, conditioned on there being rows so an empty
            table (no milestones) never forces a blank page break with nothing on it. */}
        <View break={scheduleRows.length > 0}>
          <PaymentScheduleTable packages={packagesMeta} rows={scheduleRows} light sectionStyle={{ marginTop: abovePaymentScheduleGap }} />
        </View>

        {milestones.length ? (
          <View>
            {/* The heading shares one non-wrapping group with the first payment block:
                minPresenceAhead is not honored this deep in the tree, so this is what actually
                keeps the heading from stranding at a page bottom with every block on the next. */}
            {milestones.map((milestone, index) => {
              const block = (
                <PaymentBlock index={index} milestone={milestone} rows={milestoneRows[index]} currency={currency} gap={betweenPaymentsGap} catalogItemsById={catalogItemsById} priceContext={priceContext} />
              );
              return index === 0 ? (
                <View key={milestone.id || index} wrap={false}>
                  <Text style={[styles.paymentsHeading, { marginTop: abovePaymentsGap }]}>Payments</Text>
                  {block}
                </View>
              ) : (
                <React.Fragment key={milestone.id || index}>{block}</React.Fragment>
              );
            })}
          </View>
        ) : null}

        {/* Зведена таблиця (зауваження 06.11): для фінансової пропозиції загальна прогнозована
            сума — головне число, а досі її доводилось складати з карток етапів самому. */}
        {/* Таблиця коротка (рядок на етап), тож стоїть цілою: без цього заголовок лишався внизу
            сторінки, а сама таблиця переїжджала на наступну. */}
        {summary.rows.length ? (
          <View wrap={false}>
          <PaymentScheduleTable
            title="Summary of expected expenses"
            leadLabel="Payment"
            packages={summaryColumns}
            rows={summary.rows.map(row => ({
              title: row.title || 'Payment',
              amounts: [row.programme, row.additional, row.tax, row.total].map(formatAmountTwoDecimals),
            }))}
            totals={[summary.totals.programme, summary.totals.additional, summary.totals.tax, summary.totals.total].map(formatAmountTwoDecimals)}
            light
            sectionStyle={{ marginTop: abovePaymentsGap }}
          />
          </View>
        ) : null}

        <Text style={styles.refundNote}>
          {sanitizePdfText('Estimate only, not an invoice. Any unused portion of a deposit is refunded or carried forward at the next stage.')}
        </Text>


        <Footer />
      </Page>
    </Document>
  );
};

export default ExpectedExpensesPdfDocument;
