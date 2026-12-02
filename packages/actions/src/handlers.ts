import {
  ACTIONS_CORS_HEADERS,
  BLOCKCHAIN_IDS,
  createActionHeaders,
  createPostResponse,
  type ActionGetResponse,
  type ActionPostRequest,
  type ActionPostResponse,
  type ActionsJson,
} from "@solana/actions";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import {
  buildBuyOutcomeAmmIx,
  buildDepositIx,
  buildMintLongReceiptIx,
  buildMintShortReceiptIx,
  buildPredictBuyOutcomeTokensIx,
  deriveBinaryMarketAddresses,
  deriveLongPoolAddresses,
  derivePredictMarketAddresses,
  deriveShortPoolAddresses,
  deriveVaultAddresses,
  deriveVenueMarketAddresses,
  DEVNET_USDC_MINT,
  findLpPositionPda,
  findPerpPositionPda,
  PREDICT_DEVNET_USDG_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  WRAPPED_SOL_MINT,
} from "@blender-vaults/sdk";

// ============================================================================
// BlenderVaults Solana Actions & Blinks v2.2 Handlers (Solflare-Native, W4)
// 100% PERMISSIONLESS: Every endpoint accepts arbitrary baseMint & quoteMint
// (SPL Token or Token-2022) via query parameters alongside instant presets!
// ============================================================================

export const BLENDER_ACTION_VERSION = "2.2";
export const BLENDER_BLOCKCHAIN_ID = BLOCKCHAIN_IDS.devnet;

export const BLENDER_ACTION_HEADERS: Record<string, string> = {
  ...ACTIONS_CORS_HEADERS,
  ...createActionHeaders({
    chainId: "devnet",
    actionVersion: BLENDER_ACTION_VERSION,
  }),
  "Content-Type": "application/json",
};

export interface ActionsRuntimeConfig {
  rpcUrl: string;
  baseUrl: string;
  iconUrl: string;
  /** Optional deterministic blockhash override for offline simulation/testing */
  recentBlockhashOverride?: string;
}

export function resolveActionsConfig(
  env: Record<string, string | undefined> = process.env,
): ActionsRuntimeConfig {
  const port = env.ACTIONS_PORT ?? env.PORT ?? "3001";
  const baseUrl = env.ACTIONS_BASE_URL ?? `http://127.0.0.1:${port}`;
  return {
    rpcUrl: env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
    baseUrl,
    iconUrl:
      env.ACTIONS_ICON_URL ??
      `${baseUrl}/icon.svg`,
  };
}

export const ACTIONS_JSON_SPEC: ActionsJson = {
  rules: [
    { pathPattern: "/api/actions/*", apiPath: "/api/actions/*" },
    { pathPattern: "/deposit", apiPath: "/api/actions/deposit" },
    { pathPattern: "/short", apiPath: "/api/actions/short" },
    { pathPattern: "/long", apiPath: "/api/actions/long" },
    { pathPattern: "/hedge", apiPath: "/api/actions/hedge" },
  ],
};

function parsePubkeyParam(
  raw: string | null,
  fallback: PublicKey,
  label: string,
): PublicKey {
  if (!raw || raw.trim() === "") return fallback;
  try {
    return new PublicKey(raw.trim());
  } catch {
    throw new ActionHttpError(400, `Invalid ${label} public key: ${raw}`);
  }
}

function parseTokenProgramParam(raw: string | null): PublicKey {
  if (!raw) return TOKEN_2022_PROGRAM_ID;
  if (raw.toLowerCase() === "spl" || raw.toLowerCase() === "legacy") {
    return TOKEN_PROGRAM_ID;
  }
  if (raw.toLowerCase() === "token2022" || raw.toLowerCase() === "t22") {
    return TOKEN_2022_PROGRAM_ID;
  }
  return parsePubkeyParam(raw, TOKEN_2022_PROGRAM_ID, "tokenProgram");
}

function parsePositiveAmountAtoms(
  raw: string | null,
  defaultUiAmount: number,
  decimals: number,
): { uiAmount: number; atomicAmount: bigint } {
  const parsed = raw !== null && raw.trim() !== "" ? Number(raw) : defaultUiAmount;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new ActionHttpError(400, `Amount must be a positive number, got: ${raw}`);
  }
  const scale = 10 ** decimals;
  const atomicAmount = BigInt(Math.max(1, Math.floor(parsed * scale)));
  return { uiAmount: parsed, atomicAmount };
}

function parseBigIntId(raw: string | null, fallback: bigint, label: string): bigint {
  if (!raw || raw.trim() === "") return fallback;
  try {
    const val = BigInt(raw.trim());
    if (val < 0n) throw new Error("negative");
    return val;
  } catch {
    throw new ActionHttpError(400, `Invalid ${label}: ${raw}`);
  }
}

async function resolveRecentBlockhash(config: ActionsRuntimeConfig): Promise<string> {
  if (config.recentBlockhashOverride) {
    return config.recentBlockhashOverride;
  }
  try {
    const connection = new Connection(config.rpcUrl, "confirmed");
    const { blockhash } = await connection.getLatestBlockhash();
    return blockhash;
  } catch {
    // Fallback valid 32-byte base58 dummy blockhash only if RPC unreachable in local offline preview
    return "11111111111111111111111111111111";
  }
}

export class ActionHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "ActionHttpError";
  }
}

function requireAccountFromPostBody(body: unknown): PublicKey {
  const req = body as Partial<ActionPostRequest> | null;
  if (!req || typeof req.account !== "string" || req.account.trim() === "") {
    throw new ActionHttpError(400, "Missing required 'account' public key in POST body");
  }
  try {
    return new PublicKey(req.account.trim());
  } catch {
    throw new ActionHttpError(400, `Invalid signer 'account' public key: ${req.account}`);
  }
}

// ============================================================================
// 1. GET/POST /api/actions/deposit (Permissionless Any-Mint BlenderVault)
// ============================================================================

export function handleGetDepositAction(
  url: URL,
  config: ActionsRuntimeConfig,
): ActionGetResponse {
  const strategy = (url.searchParams.get("strategy") ?? "delta-neutral-lp").toLowerCase();
  const baseMint = url.searchParams.get("baseMint") ?? WRAPPED_SOL_MINT.toBase58();
  const quoteMint = url.searchParams.get("quoteMint") ?? DEVNET_USDC_MINT.toBase58();
  const vaultId = url.searchParams.get("vaultId") ?? "1";
  const pairQuery = `strategy=${encodeURIComponent(strategy)}&vaultId=${encodeURIComponent(vaultId)}&baseMint=${encodeURIComponent(baseMint)}&quoteMint=${encodeURIComponent(quoteMint)}`;

  const strategyTitle =
    strategy === "cash-and-carry"
      ? "Cash-and-Carry Funding Arb Vault"
      : strategy === "reverse-cash-and-carry"
        ? "Reverse Cash-and-Carry (Neg-Funding) Vault"
        : "Delta-Neutral CLMM LP x 3x Short Vault";

  return {
    type: "action",
    icon: config.iconUrl,
    title: `BlenderVaults — Deposit into ${strategyTitle}`,
    description:
      "1-click ERC-4626 virtual-share protected Token-2022 bVAULT deposit. Zero-operator-key immutable ceilings; permissionless for any SPL or Token-2022 base/quote pair.",
    label: "Deposit into BlenderVault",
    links: {
      actions: [
        {
          type: "transaction",
          label: "Deposit 25 USDC",
          href: `/api/actions/deposit?amount=25&${pairQuery}`,
        },
        {
          type: "transaction",
          label: "Deposit 100 USDC",
          href: `/api/actions/deposit?amount=100&${pairQuery}`,
        },
        {
          type: "transaction",
          label: "Deposit Custom Pair & Amount",
          href: `/api/actions/deposit?amount={amount}&strategy={strategy}&vaultId={vaultId}&baseMint={baseMint}&quoteMint={quoteMint}`,
          parameters: [
            {
              name: "amount",
              label: "Deposit Quote Amount (e.g. 50)",
              required: true,
            },
            {
              name: "strategy",
              label: "Strategy (delta-neutral-lp | cash-and-carry | reverse-cash-and-carry)",
              required: false,
            },
            {
              name: "vaultId",
              label: "Vault ID (default 1)",
              required: false,
            },
            {
              name: "baseMint",
              label: "Any Base Mint Pubkey (optional, default wSOL)",
              required: false,
            },
            {
              name: "quoteMint",
              label: "Any Quote Mint Pubkey (optional, default USDC)",
              required: false,
            },
          ],
        },
      ],
    },
  };
}

export async function handlePostDepositAction(
  url: URL,
  body: unknown,
  config: ActionsRuntimeConfig,
): Promise<ActionPostResponse> {
  const depositor = requireAccountFromPostBody(body);
  const baseMint = parsePubkeyParam(
    url.searchParams.get("baseMint"),
    WRAPPED_SOL_MINT,
    "baseMint",
  );
  const quoteMint = parsePubkeyParam(
    url.searchParams.get("quoteMint"),
    DEVNET_USDC_MINT,
    "quoteMint",
  );
  const quoteDecimals = Number(url.searchParams.get("quoteDecimals") ?? "6");
  const vaultId = parseBigIntId(url.searchParams.get("vaultId"), 1n, "vaultId");
  const shortPoolId = parseBigIntId(
    url.searchParams.get("shortPoolId"),
    1n,
    "shortPoolId",
  );
  const quoteTokenProgram = parseTokenProgramParam(
    url.searchParams.get("quoteTokenProgram"),
  );
  const shareTokenProgram = parseTokenProgramParam(
    url.searchParams.get("shareTokenProgram"),
  );
  const { uiAmount, atomicAmount } = parsePositiveAmountAtoms(
    url.searchParams.get("amount"),
    100,
    quoteDecimals,
  );
  const minSharesOut = parseBigIntId(
    url.searchParams.get("minSharesOut"),
    1n,
    "minSharesOut",
  );

  const venue = deriveVenueMarketAddresses(baseMint, quoteMint);
  const shortPool = deriveShortPoolAddresses(quoteMint, baseMint, shortPoolId);
  const vault = deriveVaultAddresses(quoteMint, baseMint, vaultId);
  const [perpPosition] = findPerpPositionPda(venue.venueMarket, vault.vault);
  const [lpPosition] = findLpPositionPda(venue.venueMarket, vault.vault);

  const depositorQuoteAccount = getAssociatedTokenAddressSync(
    quoteMint,
    depositor,
    false,
    quoteTokenProgram,
  );
  const depositorShareAccount = getAssociatedTokenAddressSync(
    vault.shareMint,
    depositor,
    false,
    shareTokenProgram,
  );

  const ix = buildDepositIx({
    depositor,
    vault: vault.vault,
    shareMint: vault.shareMint,
    quoteVault: vault.quoteVault,
    baseVault: vault.baseVault,
    quoteMint,
    depositorQuoteAccount,
    depositorShareAccount,
    venueMarket: venue.venueMarket,
    perpPosition,
    lpPosition,
    shortPool: shortPool.shortPool,
    shortReceiptVault: vault.shortReceiptVault,
    quoteIn: atomicAmount,
    minSharesOut,
    quoteTokenProgram,
    shareTokenProgram,
  });

  const tx = new Transaction().add(ix);
  tx.feePayer = depositor;
  tx.recentBlockhash = await resolveRecentBlockhash(config);

  return createPostResponse({
    fields: {
      type: "transaction",
      transaction: tx,
      message: `Deposit ${uiAmount} quote units into BlenderVault #${vaultId.toString()} (${vault.vault.toBase58().slice(0, 8)}...) — mints Token-2022 bVAULT shares`,
    },
  });
}

// ============================================================================
// 2. GET/POST /api/actions/short (Permissionless Token-2022 bSHORT-Lx)
// ============================================================================

export function handleGetShortAction(
  url: URL,
  config: ActionsRuntimeConfig,
): ActionGetResponse {
  const baseMint = url.searchParams.get("baseMint") ?? WRAPPED_SOL_MINT.toBase58();
  const quoteMint = url.searchParams.get("quoteMint") ?? DEVNET_USDC_MINT.toBase58();
  const poolId = url.searchParams.get("poolId") ?? "1";
  const leverage = url.searchParams.get("leverage") ?? "3x";
  const q = `poolId=${encodeURIComponent(poolId)}&baseMint=${encodeURIComponent(baseMint)}&quoteMint=${encodeURIComponent(quoteMint)}`;

  return {
    type: "action",
    icon: config.iconUrl,
    title: `BlenderVaults — Mint Token-2022 bSHORT-${leverage} Leveraged Short`,
    description:
      "Mint composable Token-2022 bSHORT-Lx leveraged short receipt tokens with permissionless auto-rebalancing & zero freeze authority. Works for any SPL/Token-2022 base/quote mint.",
    label: `Mint bSHORT-${leverage}`,
    links: {
      actions: [
        {
          type: "transaction",
          label: `Mint 50 USDC bSHORT-${leverage}`,
          href: `/api/actions/short?amount=50&${q}`,
        },
        {
          type: "transaction",
          label: `Mint 250 USDC bSHORT-${leverage}`,
          href: `/api/actions/short?amount=250&${q}`,
        },
        {
          type: "transaction",
          label: "Custom bSHORT-Lx Pair & Amount",
          href: `/api/actions/short?amount={amount}&poolId={poolId}&baseMint={baseMint}&quoteMint={quoteMint}`,
          parameters: [
            { name: "amount", label: "Collateral Amount (quote)", required: true },
            { name: "poolId", label: "Pool ID (default 1)", required: false },
            { name: "baseMint", label: "Any Base Mint Pubkey", required: false },
            { name: "quoteMint", label: "Any Quote Mint Pubkey", required: false },
          ],
        },
      ],
    },
  };
}

export async function handlePostShortAction(
  url: URL,
  body: unknown,
  config: ActionsRuntimeConfig,
): Promise<ActionPostResponse> {
  const depositor = requireAccountFromPostBody(body);
  const baseMint = parsePubkeyParam(
    url.searchParams.get("baseMint"),
    WRAPPED_SOL_MINT,
    "baseMint",
  );
  const quoteMint = parsePubkeyParam(
    url.searchParams.get("quoteMint"),
    DEVNET_USDC_MINT,
    "quoteMint",
  );
  const quoteDecimals = Number(url.searchParams.get("quoteDecimals") ?? "6");
  const poolId = parseBigIntId(url.searchParams.get("poolId"), 1n, "poolId");
  const quoteTokenProgram = parseTokenProgramParam(
    url.searchParams.get("quoteTokenProgram"),
  );
  const shareTokenProgram = parseTokenProgramParam(
    url.searchParams.get("shareTokenProgram"),
  );
  const { uiAmount, atomicAmount } = parsePositiveAmountAtoms(
    url.searchParams.get("amount"),
    50,
    quoteDecimals,
  );
  const minSharesOut = parseBigIntId(
    url.searchParams.get("minSharesOut"),
    1n,
    "minSharesOut",
  );

  const venue = deriveVenueMarketAddresses(baseMint, quoteMint);
  const shortPool = deriveShortPoolAddresses(quoteMint, baseMint, poolId);
  const [perpPosition] = findPerpPositionPda(venue.venueMarket, shortPool.shortPool);

  const depositorQuoteAccount = getAssociatedTokenAddressSync(
    quoteMint,
    depositor,
    false,
    quoteTokenProgram,
  );
  const depositorShortShareAccount = getAssociatedTokenAddressSync(
    shortPool.shortShareMint,
    depositor,
    false,
    shareTokenProgram,
  );

  const ix = buildMintShortReceiptIx({
    depositor,
    shortPool: shortPool.shortPool,
    shortShareMint: shortPool.shortShareMint,
    quoteVault: shortPool.quoteVault,
    quoteMint,
    depositorQuoteAccount,
    depositorShortShareAccount,
    venueMarket: venue.venueMarket,
    perpPosition,
    venuePerpVault: venue.perpVault,
    quoteIn: atomicAmount,
    minSharesOut,
    quoteTokenProgram,
    shareTokenProgram,
  });

  const tx = new Transaction().add(ix);
  tx.feePayer = depositor;
  tx.recentBlockhash = await resolveRecentBlockhash(config);

  return createPostResponse({
    fields: {
      type: "transaction",
      transaction: tx,
      message: `Mint Token-2022 bSHORT-Lx receipt with ${uiAmount} quote collateral (pool #${poolId.toString()})`,
    },
  });
}

// ============================================================================
// 3. GET/POST /api/actions/long (Permissionless Token-2022 bLONG-Lx)
// ============================================================================

export function handleGetLongAction(
  url: URL,
  config: ActionsRuntimeConfig,
): ActionGetResponse {
  const baseMint = url.searchParams.get("baseMint") ?? WRAPPED_SOL_MINT.toBase58();
  const quoteMint = url.searchParams.get("quoteMint") ?? DEVNET_USDC_MINT.toBase58();
  const poolId = url.searchParams.get("poolId") ?? "2";
  const leverage = url.searchParams.get("leverage") ?? "3x";
  const q = `poolId=${encodeURIComponent(poolId)}&baseMint=${encodeURIComponent(baseMint)}&quoteMint=${encodeURIComponent(quoteMint)}`;

  return {
    type: "action",
    icon: config.iconUrl,
    title: `BlenderVaults — Mint Token-2022 bLONG-${leverage} Leveraged Long`,
    description:
      "Mint composable Token-2022 bLONG-Lx leveraged long receipt tokens for Reverse Cash-and-Carry negative-funding harvest or leveraged bull exposure. 100% permissionless for any SPL/Token-2022 pair.",
    label: `Mint bLONG-${leverage}`,
    links: {
      actions: [
        {
          type: "transaction",
          label: `Mint 50 USDC bLONG-${leverage}`,
          href: `/api/actions/long?amount=50&${q}`,
        },
        {
          type: "transaction",
          label: `Mint 250 USDC bLONG-${leverage}`,
          href: `/api/actions/long?amount=250&${q}`,
        },
        {
          type: "transaction",
          label: "Custom bLONG-Lx Pair & Amount",
          href: `/api/actions/long?amount={amount}&poolId={poolId}&baseMint={baseMint}&quoteMint={quoteMint}`,
          parameters: [
            { name: "amount", label: "Collateral Amount (quote)", required: true },
            { name: "poolId", label: "Pool ID (default 2)", required: false },
            { name: "baseMint", label: "Any Base Mint Pubkey", required: false },
            { name: "quoteMint", label: "Any Quote Mint Pubkey", required: false },
          ],
        },
      ],
    },
  };
}

export async function handlePostLongAction(
  url: URL,
  body: unknown,
  config: ActionsRuntimeConfig,
): Promise<ActionPostResponse> {
  const depositor = requireAccountFromPostBody(body);
  const baseMint = parsePubkeyParam(
    url.searchParams.get("baseMint"),
    WRAPPED_SOL_MINT,
    "baseMint",
  );
  const quoteMint = parsePubkeyParam(
    url.searchParams.get("quoteMint"),
    DEVNET_USDC_MINT,
    "quoteMint",
  );
  const quoteDecimals = Number(url.searchParams.get("quoteDecimals") ?? "6");
  const poolId = parseBigIntId(url.searchParams.get("poolId"), 2n, "poolId");
  const quoteTokenProgram = parseTokenProgramParam(
    url.searchParams.get("quoteTokenProgram"),
  );
  const shareTokenProgram = parseTokenProgramParam(
    url.searchParams.get("shareTokenProgram"),
  );
  const { uiAmount, atomicAmount } = parsePositiveAmountAtoms(
    url.searchParams.get("amount"),
    50,
    quoteDecimals,
  );
  const minSharesOut = parseBigIntId(
    url.searchParams.get("minSharesOut"),
    1n,
    "minSharesOut",
  );

  const venue = deriveVenueMarketAddresses(baseMint, quoteMint);
  const longPool = deriveLongPoolAddresses(quoteMint, baseMint, poolId);
  const [perpPosition] = findPerpPositionPda(venue.venueMarket, longPool.longPool);

  const depositorQuoteAccount = getAssociatedTokenAddressSync(
    quoteMint,
    depositor,
    false,
    quoteTokenProgram,
  );
  const depositorLongShareAccount = getAssociatedTokenAddressSync(
    longPool.longShareMint,
    depositor,
    false,
    shareTokenProgram,
  );

  const ix = buildMintLongReceiptIx({
    depositor,
    longPool: longPool.longPool,
    longShareMint: longPool.longShareMint,
    quoteVault: longPool.quoteVault,
    quoteMint,
    depositorQuoteAccount,
    depositorLongShareAccount,
    venueMarket: venue.venueMarket,
    perpPosition,
    venuePerpVault: venue.perpVault,
    quoteIn: atomicAmount,
    minSharesOut,
    quoteTokenProgram,
    shareTokenProgram,
  });

  const tx = new Transaction().add(ix);
  tx.feePayer = depositor;
  tx.recentBlockhash = await resolveRecentBlockhash(config);

  return createPostResponse({
    fields: {
      type: "transaction",
      transaction: tx,
      message: `Mint Token-2022 bLONG-Lx receipt with ${uiAmount} quote collateral (pool #${poolId.toString()})`,
    },
  });
}

// ============================================================================
// 4. GET/POST /api/actions/hedge (blender_binary & $PREDICT pm-AMM)
// ============================================================================

export function handleGetHedgeAction(
  url: URL,
  config: ActionsRuntimeConfig,
): ActionGetResponse {
  const venue = (url.searchParams.get("venue") ?? "blender-binary").toLowerCase();
  const marketId = url.searchParams.get("marketId") ?? "101";
  const collateralMint =
    url.searchParams.get("collateralMint") ?? PREDICT_DEVNET_USDG_MINT.toBase58();
  const baseQ = `venue=${encodeURIComponent(venue)}&marketId=${encodeURIComponent(marketId)}&collateralMint=${encodeURIComponent(collateralMint)}`;

  return {
    type: "action",
    icon: config.iconUrl,
    title: "BlenderVaults — Buy Binary Tail Hedge (Gaussian pm-AMM)",
    description:
      "Acquire FUNDING_NEG (funding-flip shield) or OUT_OF_RANGE (CLMM breakout IL shield) via blender_binary or $PREDICT pm-AMM (Paradigm Gaussian invariant). Permissionless for any collateral mint.",
    label: "Buy Binary Hedge",
    links: {
      actions: [
        {
          type: "transaction",
          label: "Buy 25 USDG FUNDING_NEG",
          href: `/api/actions/hedge?side=FUNDING_NEG&amount=25&${baseQ}`,
        },
        {
          type: "transaction",
          label: "Buy 25 USDG OUT_OF_RANGE",
          href: `/api/actions/hedge?side=OUT_OF_RANGE&amount=25&${baseQ}`,
        },
        {
          type: "transaction",
          label: "Route via $PREDICT pm-AMM",
          href: `/api/actions/hedge?side=FUNDING_NEG&amount=25&venue=predict&marketId=${encodeURIComponent(marketId)}&collateralMint=${encodeURIComponent(collateralMint)}`,
        },
        {
          type: "transaction",
          label: "Custom Binary Hedge",
          href: `/api/actions/hedge?side={side}&amount={amount}&venue={venue}&marketId={marketId}&collateralMint={collateralMint}`,
          parameters: [
            {
              name: "side",
              label: "Outcome (FUNDING_NEG | FUNDING_POS | OUT_OF_RANGE | IN_RANGE)",
              required: true,
            },
            { name: "amount", label: "Collateral Amount", required: true },
            { name: "venue", label: "Venue (blender-binary | predict)", required: false },
            { name: "marketId", label: "Market ID (default 101)", required: false },
            { name: "collateralMint", label: "Any Collateral Mint Pubkey", required: false },
          ],
        },
      ],
    },
  };
}

export async function handlePostHedgeAction(
  url: URL,
  body: unknown,
  config: ActionsRuntimeConfig,
): Promise<ActionPostResponse> {
  const trader = requireAccountFromPostBody(body);
  const side = (url.searchParams.get("side") ?? "FUNDING_NEG").toUpperCase();
  const venue = (url.searchParams.get("venue") ?? "blender-binary").toLowerCase();
  const marketId = parseBigIntId(url.searchParams.get("marketId"), 101n, "marketId");
  const collateralMint = parsePubkeyParam(
    url.searchParams.get("collateralMint"),
    PREDICT_DEVNET_USDG_MINT,
    "collateralMint",
  );
  const collateralDecimals = Number(
    url.searchParams.get("collateralDecimals") ?? "6",
  );
  const tokenProgram = parseTokenProgramParam(
    url.searchParams.get("tokenProgram"),
  );
  const { uiAmount, atomicAmount } = parsePositiveAmountAtoms(
    url.searchParams.get("amount"),
    25,
    collateralDecimals,
  );
  const minOutcomeOut = parseBigIntId(
    url.searchParams.get("minOutcomeOut"),
    1n,
    "minOutcomeOut",
  );

  // PASS = FUNDING_POS / IN_RANGE / YES; FAIL = FUNDING_NEG / OUT_OF_RANGE / NO
  const buyPass =
    side === "FUNDING_POS" || side === "IN_RANGE" || side === "PASS" || side === "YES";

  const traderCollateralAccount = getAssociatedTokenAddressSync(
    collateralMint,
    trader,
    false,
    tokenProgram,
  );

  let ix;
  let routeLabel: string;

  if (venue === "predict" || venue === "predict-pm-amm") {
    const predict = derivePredictMarketAddresses(marketId);
    const outcomeMint = buyPass ? predict.yesMint : predict.noMint;
    const traderOutcomeAccount = getAssociatedTokenAddressSync(
      outcomeMint,
      trader,
      false,
      tokenProgram,
    );
    const poolYesVault = getAssociatedTokenAddressSync(
      predict.yesMint,
      predict.pool,
      true,
      tokenProgram,
    );
    const poolNoVault = getAssociatedTokenAddressSync(
      predict.noMint,
      predict.pool,
      true,
      tokenProgram,
    );
    ix = buildPredictBuyOutcomeTokensIx({
      trader,
      market: predict.market,
      pool: predict.pool,
      collateralMint,
      collateralVault: predict.collateralVault,
      yesMint: predict.yesMint,
      noMint: predict.noMint,
      poolYesVault,
      poolNoVault,
      traderCollateralAccount,
      traderOutcomeAccount,
      collateralIn: atomicAmount,
      buyYes: buyPass,
      minOutcomeOut,
      tokenProgram,
    });
    routeLabel = "$PREDICT pm-AMM";
  } else {
    const bin = deriveBinaryMarketAddresses(marketId);
    const outcomeMint = buyPass ? bin.passMint : bin.failMint;
    const traderOutcomeAccount = getAssociatedTokenAddressSync(
      outcomeMint,
      trader,
      false,
      tokenProgram,
    );
    ix = buildBuyOutcomeAmmIx({
      trader,
      binaryMarket: bin.binaryMarket,
      collateralMint,
      collateralEscrow: bin.collateralEscrow,
      passMint: bin.passMint,
      failMint: bin.failMint,
      ammPassVault: bin.ammPassVault,
      ammFailVault: bin.ammFailVault,
      traderCollateralAccount,
      traderOutcomeAccount,
      collateralIn: atomicAmount,
      buyPass,
      minOutcomeOut,
      tokenProgram,
    });
    routeLabel = "blender_binary Gaussian pm-AMM";
  }

  const tx = new Transaction().add(ix);
  tx.feePayer = trader;
  tx.recentBlockhash = await resolveRecentBlockhash(config);

  return createPostResponse({
    fields: {
      type: "transaction",
      transaction: tx,
      message: `Buy ${side} binary hedge (${uiAmount} collateral) on market #${marketId.toString()} via ${routeLabel}`,
    },
  });
}

// ============================================================================
// Unified Request Router (Framework-Agnostic for Node HTTP / Bun / Edge)
// ============================================================================

export interface ActionHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export async function dispatchActionRequest(args: {
  method: string;
  url: string;
  bodyText?: string;
  config?: ActionsRuntimeConfig;
}): Promise<ActionHttpResponse> {
  const config = args.config ?? resolveActionsConfig();
  const method = args.method.toUpperCase();
  const parsedUrl = new URL(args.url, config.baseUrl);
  const path = parsedUrl.pathname.replace(/\/+$/, "") || "/";

  if (method === "OPTIONS") {
    return { status: 204, headers: { ...BLENDER_ACTION_HEADERS }, body: "" };
  }

  try {
    if (method === "GET" && path === "/actions.json") {
      return {
        status: 200,
        headers: { ...BLENDER_ACTION_HEADERS },
        body: JSON.stringify(ACTIONS_JSON_SPEC),
      };
    }

    if (method === "GET" && path === "/health") {
      return {
        status: 200,
        headers: { ...BLENDER_ACTION_HEADERS },
        body: JSON.stringify({
          ok: true,
          service: "@blender-vaults/actions",
          actionVersion: BLENDER_ACTION_VERSION,
          blockchainId: BLENDER_BLOCKCHAIN_ID,
          endpoints: [
            "/actions.json",
            "/api/actions/deposit",
            "/api/actions/short",
            "/api/actions/long",
            "/api/actions/hedge",
          ],
        }),
      };
    }

    if (method === "GET" && path === "/icon.svg") {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="24" fill="#141026"/><circle cx="64" cy="64" r="40" fill="none" stroke="#FF9C24" stroke-width="8"/><path d="M44 64 L64 40 L84 64 L64 88 Z" fill="#10E5A0"/></svg>`;
      return {
        status: 200,
        headers: {
          ...BLENDER_ACTION_HEADERS,
          "Content-Type": "image/svg+xml",
        },
        body: svg,
      };
    }

    if (method === "GET") {
      if (path === "/api/actions/deposit") {
        return {
          status: 200,
          headers: { ...BLENDER_ACTION_HEADERS },
          body: JSON.stringify(handleGetDepositAction(parsedUrl, config)),
        };
      }
      if (path === "/api/actions/short") {
        return {
          status: 200,
          headers: { ...BLENDER_ACTION_HEADERS },
          body: JSON.stringify(handleGetShortAction(parsedUrl, config)),
        };
      }
      if (path === "/api/actions/long") {
        return {
          status: 200,
          headers: { ...BLENDER_ACTION_HEADERS },
          body: JSON.stringify(handleGetLongAction(parsedUrl, config)),
        };
      }
      if (path === "/api/actions/hedge") {
        return {
          status: 200,
          headers: { ...BLENDER_ACTION_HEADERS },
          body: JSON.stringify(handleGetHedgeAction(parsedUrl, config)),
        };
      }
    }

    if (method === "POST") {
      let parsedBody: unknown = {};
      if (args.bodyText && args.bodyText.trim() !== "") {
        try {
          parsedBody = JSON.parse(args.bodyText);
        } catch {
          throw new ActionHttpError(400, "Invalid JSON request body");
        }
      }

      if (path === "/api/actions/deposit") {
        const res = await handlePostDepositAction(parsedUrl, parsedBody, config);
        return {
          status: 200,
          headers: { ...BLENDER_ACTION_HEADERS },
          body: JSON.stringify(res),
        };
      }
      if (path === "/api/actions/short") {
        const res = await handlePostShortAction(parsedUrl, parsedBody, config);
        return {
          status: 200,
          headers: { ...BLENDER_ACTION_HEADERS },
          body: JSON.stringify(res),
        };
      }
      if (path === "/api/actions/long") {
        const res = await handlePostLongAction(parsedUrl, parsedBody, config);
        return {
          status: 200,
          headers: { ...BLENDER_ACTION_HEADERS },
          body: JSON.stringify(res),
        };
      }
      if (path === "/api/actions/hedge") {
        const res = await handlePostHedgeAction(parsedUrl, parsedBody, config);
        return {
          status: 200,
          headers: { ...BLENDER_ACTION_HEADERS },
          body: JSON.stringify(res),
        };
      }
    }

    return {
      status: 404,
      headers: { ...BLENDER_ACTION_HEADERS },
      body: JSON.stringify({ error: `Not Found: ${method} ${path}` }),
    };
  } catch (err) {
    const status = err instanceof ActionHttpError ? err.statusCode : 500;
    const message = err instanceof Error ? err.message : String(err);
    return {
      status,
      headers: { ...BLENDER_ACTION_HEADERS },
      body: JSON.stringify({ error: message }),
    };
  }
}
