import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { D } from '@edusphere/validation';
import { env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { DomainError, notFound } from '../../common/http';
import type { AccessContext } from '../../common/access.service';
import { FeesService } from './fees.service';

/**
 * Online payment gateways (JazzCash, Easypaisa).
 *
 * IMPORTANT: no payment is ever marked as received without a provider
 * callback whose signature verifies against the merchant secret. Without
 * merchant credentials the initiation endpoint returns 503 and NOTHING is
 * simulated. Sandbox mode uses the providers' official sandbox endpoints,
 * which still require sandbox merchant credentials from the provider.
 */
@Injectable()
export class GatewayService {
  private readonly logger = new Logger('Gateway');
  constructor(private prisma: PrismaService, private fees: FeesService) {}

  status() {
    return {
      jazzcash: { configured: !!(env().JAZZCASH_MERCHANT_ID && env().JAZZCASH_PASSWORD && env().JAZZCASH_INTEGRITY_SALT), environment: env().JAZZCASH_ENV },
      easypaisa: { configured: !!(env().EASYPAISA_STORE_ID && env().EASYPAISA_HASH_KEY), environment: env().EASYPAISA_ENV },
    };
  }

  /** JazzCash HMAC-SHA256: integrity salt + '&' + values of non-empty pp_ fields sorted by key, joined with '&'. */
  static jazzcashHash(fields: Record<string, string>, salt: string) {
    const values = Object.keys(fields)
      .filter((k) => k.startsWith('pp_') && k !== 'pp_SecureHash' && fields[k] !== '' && fields[k] != null)
      .sort()
      .map((k) => fields[k]);
    return createHmac('sha256', salt).update([salt, ...values].join('&')).digest('hex').toUpperCase();
  }

  /** Easypaisa: HMAC-SHA256 (base64) of "key=value&..." sorted by key with the store hash key. */
  static easypaisaHash(fields: Record<string, string>, key: string) {
    const s = Object.keys(fields).filter((k) => k !== 'merchantHashedReq' && k !== 'signature').sort().map((k) => `${k}=${fields[k]}`).join('&');
    return createHmac('sha256', key).update(s).digest('base64');
  }

  private safeEq(a: string, b: string) {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  }

  async initiate(ctx: AccessContext, provider: 'JAZZCASH' | 'EASYPAISA', invoiceId: string, returnUrl: string) {
    const st = this.status();
    if ((provider === 'JAZZCASH' && !st.jazzcash.configured) || (provider === 'EASYPAISA' && !st.easypaisa.configured)) {
      throw new DomainError('GATEWAY_NOT_CONFIGURED', `${provider} is not configured. Ask the institution to add merchant credentials (see docs/DEPLOYMENT.md#payment-gateways). Please pay at the bank using the challan.`, HttpStatus.SERVICE_UNAVAILABLE);
    }
    const inv = await this.fees.invoice(ctx, invoiceId);
    const balance = D(inv.total).minus(inv.paidAmount);
    if (balance.lte(0)) throw new DomainError('NOTHING_DUE', 'This invoice is already paid');
    const txnRef = `T${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const amountPaisa = balance.mul(100).toFixed(0);
    let fields: Record<string, string>;
    let actionUrl: string;
    if (provider === 'JAZZCASH') {
      const now = new Date();
      const fmt = (d: Date) => d.toISOString().replace(/[-:T]/g, '').slice(0, 14);
      fields = {
        pp_Version: '1.1', pp_TxnType: 'MWALLET', pp_Language: 'EN', pp_MerchantID: env().JAZZCASH_MERCHANT_ID!, pp_Password: env().JAZZCASH_PASSWORD!,
        pp_TxnRefNo: txnRef, pp_Amount: amountPaisa, pp_TxnCurrency: 'PKR', pp_TxnDateTime: fmt(now), pp_BillReference: inv.challanNo,
        pp_Description: `Fee ${inv.challanNo}`.slice(0, 40), pp_TxnExpiryDateTime: fmt(new Date(now.getTime() + 3_600_000)), pp_ReturnURL: returnUrl, ppmpf_1: inv.studentId,
      };
      fields.pp_SecureHash = GatewayService.jazzcashHash(fields, env().JAZZCASH_INTEGRITY_SALT!);
      actionUrl = env().JAZZCASH_ENV === 'production'
        ? 'https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/'
        : 'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/';
    } else {
      fields = { storeId: env().EASYPAISA_STORE_ID!, amount: balance.toFixed(1), postBackURL: returnUrl, orderRefNum: txnRef, paymentMethod: 'MA_PAYMENT_METHOD' };
      fields.merchantHashedReq = GatewayService.easypaisaHash(fields, env().EASYPAISA_HASH_KEY!);
      actionUrl = env().EASYPAISA_ENV === 'production' ? 'https://easypay.easypaisa.com.pk/easypay/Index.jsf' : 'https://easypaystg.easypaisa.com.pk/easypay/Index.jsf';
    }
    await this.prisma.gatewayTransaction.create({ data: { provider, invoiceId: inv.id, amount: balance.toFixed(2), providerRef: txnRef, status: 'INITIATED', requestPayload: { ...fields, pp_Password: undefined } as never } });
    return { provider, actionUrl, method: 'POST', fields };
  }

  /** Provider callback (server-to-server or browser POST). Only signature-verified successes record a payment. */
  async callback(provider: 'JAZZCASH' | 'EASYPAISA', body: Record<string, string>) {
    const ref = provider === 'JAZZCASH' ? body.pp_TxnRefNo : body.orderRefNum;
    const gt = ref ? await this.prisma.gatewayTransaction.findUnique({ where: { provider_providerRef: { provider, providerRef: ref } } }) : null;
    if (!gt) throw notFound('Transaction');
    let valid = false;
    let success = false;
    if (provider === 'JAZZCASH') {
      const salt = env().JAZZCASH_INTEGRITY_SALT;
      valid = !!salt && !!body.pp_SecureHash && this.safeEq(GatewayService.jazzcashHash(body, salt), String(body.pp_SecureHash).toUpperCase());
      success = body.pp_ResponseCode === '000';
      if (valid && success && body.pp_Amount !== D(gt.amount).mul(100).toFixed(0)) valid = false;
    } else {
      const key = env().EASYPAISA_HASH_KEY;
      valid = !!key && !!body.signature && this.safeEq(GatewayService.easypaisaHash(body, key), body.signature);
      success = body.status === 'PAID' || body.responseCode === '0000';
    }
    await this.prisma.gatewayTransaction.update({ where: { id: gt.id }, data: { responsePayload: body as never, signatureValid: valid, status: valid ? (success ? 'SUCCESS' : 'FAILED') : 'INVALID_SIGNATURE' } });
    if (!valid) {
      this.logger.warn(`Rejected ${provider} callback with invalid signature for ${ref}`);
      throw new DomainError('INVALID_SIGNATURE', 'Callback signature verification failed', HttpStatus.BAD_REQUEST);
    }
    if (!success || !gt.invoiceId) return { recorded: false };
    const inv = await this.prisma.invoice.findUniqueOrThrow({ where: { id: gt.invoiceId } });
    const payment = await this.fees.recordPayment(null, {
      institutionId: inv.institutionId, studentId: inv.studentId, amount: D(gt.amount).toFixed(2), method: provider, reference: ref,
      idempotencyKey: `${provider}:${ref}`, gateway: provider, gatewayTxnId: `${provider}:${ref}`, invoiceIds: [inv.id],
    } as never);
    await this.prisma.gatewayTransaction.update({ where: { id: gt.id }, data: { paymentId: (payment as { id: string }).id } });
    return { recorded: true, receiptNo: (payment as { receiptNo: string }).receiptNo };
  }
}
