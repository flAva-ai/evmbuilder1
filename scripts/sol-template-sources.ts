/** Anchor sources for the extra Solana templates (see scripts/gen-templates.ts). */
export interface SolTemplateSource {
  key: string;
  title: string;
  description: string;
  code: string;
}

export const SOL_TEMPLATE_SOURCES: SolTemplateSource[] = [
  {
    key: "sol-guestbook",
    title: "Guestbook",
    description: "One message per wallet in its own PDA: sign, edit, and close to get the rent back",
    code: `use anchor_lang::prelude::*;

declare_id!("Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS");

#[program]
pub mod guestbook {
    use super::*;

    pub fn sign(ctx: Context<Sign>, message: String) -> Result<()> {
        require!(!message.is_empty(), GuestbookError::EmptyMessage);
        require!(message.len() <= 140, GuestbookError::MessageTooLong);
        let entry = &mut ctx.accounts.entry;
        entry.author = ctx.accounts.author.key();
        entry.message = message;
        entry.signed_at = Clock::get()?.unix_timestamp;
        entry.bump = ctx.bumps.entry;
        emit!(Signed { author: entry.author });
        Ok(())
    }

    pub fn edit(ctx: Context<Edit>, message: String) -> Result<()> {
        require!(!message.is_empty(), GuestbookError::EmptyMessage);
        require!(message.len() <= 140, GuestbookError::MessageTooLong);
        let entry = &mut ctx.accounts.entry;
        entry.message = message;
        Ok(())
    }

    pub fn remove(_ctx: Context<Remove>) -> Result<()> {
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Sign<'info> {
    #[account(mut)]
    pub author: Signer<'info>,
    #[account(init, payer = author, space = 8 + Entry::INIT_SPACE, seeds = [b"entry", author.key().as_ref()], bump)]
    pub entry: Account<'info, Entry>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Edit<'info> {
    pub author: Signer<'info>,
    #[account(mut, seeds = [b"entry", author.key().as_ref()], bump = entry.bump, has_one = author)]
    pub entry: Account<'info, Entry>,
}

#[derive(Accounts)]
pub struct Remove<'info> {
    #[account(mut)]
    pub author: Signer<'info>,
    #[account(mut, close = author, seeds = [b"entry", author.key().as_ref()], bump = entry.bump, has_one = author)]
    pub entry: Account<'info, Entry>,
}

#[account]
#[derive(InitSpace)]
pub struct Entry {
    pub author: Pubkey,
    #[max_len(140)]
    pub message: String,
    pub signed_at: i64,
    pub bump: u8,
}

#[event]
pub struct Signed {
    pub author: Pubkey,
}

#[error_code]
pub enum GuestbookError {
    #[msg("The message can't be empty")]
    EmptyMessage,
    #[msg("The message can be at most 140 characters")]
    MessageTooLong,
}
`,
  },
  {
    key: "sol-crowdfund",
    title: "Crowdfunding",
    description: "All-or-nothing SOL campaign (one pledge per backer): reach the goal by the deadline, or everyone is refunded",
    code: `use anchor_lang::prelude::*;

declare_id!("Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS");

#[program]
pub mod crowdfund {
    use super::*;

    pub fn create_campaign(ctx: Context<CreateCampaign>, goal: u64, duration_secs: i64) -> Result<()> {
        require!(goal > 0, CrowdfundError::BadSetup);
        require!(duration_secs > 0, CrowdfundError::BadSetup);
        let campaign = &mut ctx.accounts.campaign;
        campaign.creator = ctx.accounts.creator.key();
        campaign.goal = goal;
        campaign.deadline = Clock::get()?.unix_timestamp.checked_add(duration_secs).ok_or(CrowdfundError::BadSetup)?;
        campaign.raised = 0;
        campaign.claimed = false;
        campaign.bump = ctx.bumps.campaign;
        Ok(())
    }

    pub fn pledge(ctx: Context<Pledge>, amount: u64) -> Result<()> {
        require!(amount > 0, CrowdfundError::ZeroAmount);
        require!(Clock::get()?.unix_timestamp < ctx.accounts.campaign.deadline, CrowdfundError::CampaignEnded);
        let cpi = anchor_lang::system_program::Transfer {
            from: ctx.accounts.backer.to_account_info(),
            to: ctx.accounts.campaign.to_account_info(),
        };
        anchor_lang::system_program::transfer(
            CpiContext::new(ctx.accounts.system_program.to_account_info(), cpi),
            amount,
        )?;
        let campaign = &mut ctx.accounts.campaign;
        campaign.raised = campaign.raised.checked_add(amount).ok_or(CrowdfundError::Overflow)?;
        let pledge = &mut ctx.accounts.pledge;
        pledge.backer = ctx.accounts.backer.key();
        pledge.campaign = campaign.key();
        pledge.amount = amount;
        pledge.bump = ctx.bumps.pledge;
        emit!(Pledged { backer: pledge.backer, amount });
        Ok(())
    }

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let campaign = &mut ctx.accounts.campaign;
        require!(Clock::get()?.unix_timestamp >= campaign.deadline, CrowdfundError::CampaignRunning);
        require!(campaign.raised >= campaign.goal, CrowdfundError::GoalNotReached);
        require!(!campaign.claimed, CrowdfundError::AlreadyClaimed);
        campaign.claimed = true;
        let campaign_info = campaign.to_account_info();
        let rent_min = Rent::get()?.minimum_balance(campaign_info.data_len());
        let payout = campaign_info.lamports().saturating_sub(rent_min);
        **campaign_info.try_borrow_mut_lamports()? -= payout;
        **ctx.accounts.creator.to_account_info().try_borrow_mut_lamports()? += payout;
        Ok(())
    }

    pub fn refund(ctx: Context<Refund>) -> Result<()> {
        let campaign = &mut ctx.accounts.campaign;
        require!(Clock::get()?.unix_timestamp >= campaign.deadline, CrowdfundError::CampaignRunning);
        require!(campaign.raised < campaign.goal, CrowdfundError::GoalReached);
        let amount = ctx.accounts.pledge.amount;
        campaign.raised = campaign.raised.saturating_sub(amount);
        let campaign_info = campaign.to_account_info();
        **campaign_info.try_borrow_mut_lamports()? -= amount;
        **ctx.accounts.backer.to_account_info().try_borrow_mut_lamports()? += amount;
        emit!(Refunded { backer: ctx.accounts.backer.key(), amount });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct CreateCampaign<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(init, payer = creator, space = 8 + Campaign::INIT_SPACE, seeds = [b"campaign", creator.key().as_ref()], bump)]
    pub campaign: Account<'info, Campaign>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Pledge<'info> {
    #[account(mut)]
    pub backer: Signer<'info>,
    #[account(mut, seeds = [b"campaign", campaign.creator.as_ref()], bump = campaign.bump)]
    pub campaign: Account<'info, Campaign>,
    #[account(init, payer = backer, space = 8 + PledgeRecord::INIT_SPACE, seeds = [b"pledge", campaign.key().as_ref(), backer.key().as_ref()], bump)]
    pub pledge: Account<'info, PledgeRecord>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut, seeds = [b"campaign", creator.key().as_ref()], bump = campaign.bump, has_one = creator)]
    pub campaign: Account<'info, Campaign>,
}

#[derive(Accounts)]
pub struct Refund<'info> {
    #[account(mut)]
    pub backer: Signer<'info>,
    #[account(mut, seeds = [b"campaign", campaign.creator.as_ref()], bump = campaign.bump)]
    pub campaign: Account<'info, Campaign>,
    #[account(mut, close = backer, seeds = [b"pledge", campaign.key().as_ref(), backer.key().as_ref()], bump = pledge.bump, has_one = backer)]
    pub pledge: Account<'info, PledgeRecord>,
}

#[account]
#[derive(InitSpace)]
pub struct Campaign {
    pub creator: Pubkey,
    pub goal: u64,
    pub deadline: i64,
    pub raised: u64,
    pub claimed: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct PledgeRecord {
    pub backer: Pubkey,
    pub campaign: Pubkey,
    pub amount: u64,
    pub bump: u8,
}

#[event]
pub struct Pledged {
    pub backer: Pubkey,
    pub amount: u64,
}

#[event]
pub struct Refunded {
    pub backer: Pubkey,
    pub amount: u64,
}

#[error_code]
pub enum CrowdfundError {
    #[msg("Goal and duration must be greater than zero")]
    BadSetup,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("The campaign has ended")]
    CampaignEnded,
    #[msg("The campaign is still running")]
    CampaignRunning,
    #[msg("The goal was not reached")]
    GoalNotReached,
    #[msg("The goal was reached, so there are no refunds")]
    GoalReached,
    #[msg("The funds were already claimed")]
    AlreadyClaimed,
    #[msg("Arithmetic overflow")]
    Overflow,
}
`,
  },
  {
    key: "sol-tip-jar",
    title: "Tip Jar",
    description: "Creators register a jar, fans tip SOL straight to the creator with a message, totals are kept on chain",
    code: `use anchor_lang::prelude::*;

declare_id!("Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS");

#[program]
pub mod tip_jar {
    use super::*;

    pub fn open_jar(ctx: Context<OpenJar>) -> Result<()> {
        let jar = &mut ctx.accounts.jar;
        jar.creator = ctx.accounts.creator.key();
        jar.total = 0;
        jar.tips = 0;
        jar.bump = ctx.bumps.jar;
        Ok(())
    }

    pub fn tip(ctx: Context<Tip>, amount: u64, message: String) -> Result<()> {
        require!(amount > 0, TipError::ZeroAmount);
        require!(message.len() <= 100, TipError::MessageTooLong);
        let cpi = anchor_lang::system_program::Transfer {
            from: ctx.accounts.fan.to_account_info(),
            to: ctx.accounts.recipient.to_account_info(),
        };
        anchor_lang::system_program::transfer(
            CpiContext::new(ctx.accounts.system_program.to_account_info(), cpi),
            amount,
        )?;
        let jar = &mut ctx.accounts.jar;
        jar.total = jar.total.checked_add(amount).ok_or(TipError::Overflow)?;
        jar.tips = jar.tips.checked_add(1).ok_or(TipError::Overflow)?;
        emit!(Tipped { jar: jar.key(), fan: ctx.accounts.fan.key(), amount, message });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct OpenJar<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(init, payer = creator, space = 8 + Jar::INIT_SPACE, seeds = [b"jar", creator.key().as_ref()], bump)]
    pub jar: Account<'info, Jar>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Tip<'info> {
    #[account(mut)]
    pub fan: Signer<'info>,
    /// CHECK: only receives lamports; the constraint on the jar ties it to the jar's creator
    #[account(mut)]
    pub recipient: UncheckedAccount<'info>,
    #[account(mut, seeds = [b"jar", recipient.key().as_ref()], bump = jar.bump, constraint = jar.creator == recipient.key())]
    pub jar: Account<'info, Jar>,
    pub system_program: Program<'info, System>,
}

#[account]
#[derive(InitSpace)]
pub struct Jar {
    pub creator: Pubkey,
    pub total: u64,
    pub tips: u64,
    pub bump: u8,
}

#[event]
pub struct Tipped {
    pub jar: Pubkey,
    pub fan: Pubkey,
    pub amount: u64,
    pub message: String,
}

#[error_code]
pub enum TipError {
    #[msg("A tip must be more than zero")]
    ZeroAmount,
    #[msg("The message can be at most 100 characters")]
    MessageTooLong,
    #[msg("Arithmetic overflow")]
    Overflow,
}
`,
  },
  {
    key: "sol-escrow",
    title: "Escrow with Arbiter",
    description: "A buyer locks SOL for a seller; a named arbiter releases it to the seller or refunds the buyer, and the buyer can reclaim after a deadline",
    code: `use anchor_lang::prelude::*;

declare_id!("Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS");

#[program]
pub mod escrow {
    use super::*;

    pub fn create(ctx: Context<Create>, taker: Pubkey, arbiter: Pubkey, amount: u64, expires_at: i64) -> Result<()> {
        require!(amount > 0, EscrowError::ZeroAmount);
        require!(expires_at > Clock::get()?.unix_timestamp, EscrowError::DeadlineInPast);
        let cpi = anchor_lang::system_program::Transfer {
            from: ctx.accounts.maker.to_account_info(),
            to: ctx.accounts.escrow.to_account_info(),
        };
        anchor_lang::system_program::transfer(
            CpiContext::new(ctx.accounts.system_program.to_account_info(), cpi),
            amount,
        )?;
        let e = &mut ctx.accounts.escrow;
        e.maker = ctx.accounts.maker.key();
        e.taker = taker;
        e.arbiter = arbiter;
        e.amount = amount;
        e.expires_at = expires_at;
        e.bump = ctx.bumps.escrow;
        Ok(())
    }

    /// The arbiter decides the seller has earned it.
    pub fn release(ctx: Context<Release>) -> Result<()> {
        let amount = ctx.accounts.escrow.amount;
        **ctx.accounts.escrow.to_account_info().try_borrow_mut_lamports()? -= amount;
        **ctx.accounts.taker.to_account_info().try_borrow_mut_lamports()? += amount;
        Ok(())
    }

    /// The arbiter sends the money back to the buyer.
    pub fn refund(ctx: Context<Refund>) -> Result<()> {
        let amount = ctx.accounts.escrow.amount;
        **ctx.accounts.escrow.to_account_info().try_borrow_mut_lamports()? -= amount;
        **ctx.accounts.maker.to_account_info().try_borrow_mut_lamports()? += amount;
        Ok(())
    }

    /// If nobody decided by the deadline, the buyer can take it back.
    pub fn reclaim(ctx: Context<Reclaim>) -> Result<()> {
        require!(Clock::get()?.unix_timestamp >= ctx.accounts.escrow.expires_at, EscrowError::NotExpired);
        let amount = ctx.accounts.escrow.amount;
        **ctx.accounts.escrow.to_account_info().try_borrow_mut_lamports()? -= amount;
        **ctx.accounts.maker.to_account_info().try_borrow_mut_lamports()? += amount;
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(taker: Pubkey)]
pub struct Create<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,
    #[account(init, payer = maker, space = 8 + Deal::INIT_SPACE, seeds = [b"escrow", maker.key().as_ref(), taker.as_ref()], bump)]
    pub escrow: Account<'info, Deal>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Release<'info> {
    pub arbiter: Signer<'info>,
    /// CHECK: receives the funds; the address must be the taker recorded in the deal
    #[account(mut, address = escrow.taker)]
    pub taker: UncheckedAccount<'info>,
    /// CHECK: gets the leftover rent when the deal closes; must be the maker recorded in the deal
    #[account(mut, address = escrow.maker)]
    pub maker: UncheckedAccount<'info>,
    #[account(mut, close = maker, has_one = arbiter)]
    pub escrow: Account<'info, Deal>,
}

#[derive(Accounts)]
pub struct Refund<'info> {
    pub arbiter: Signer<'info>,
    /// CHECK: gets the refund and the leftover rent; must be the maker recorded in the deal
    #[account(mut, address = escrow.maker)]
    pub maker: UncheckedAccount<'info>,
    #[account(mut, close = maker, has_one = arbiter)]
    pub escrow: Account<'info, Deal>,
}

#[derive(Accounts)]
pub struct Reclaim<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,
    #[account(mut, close = maker, has_one = maker)]
    pub escrow: Account<'info, Deal>,
}

#[account]
#[derive(InitSpace)]
pub struct Deal {
    pub maker: Pubkey,
    pub taker: Pubkey,
    pub arbiter: Pubkey,
    pub amount: u64,
    pub expires_at: i64,
    pub bump: u8,
}

#[error_code]
pub enum EscrowError {
    #[msg("The amount must be more than zero")]
    ZeroAmount,
    #[msg("The deadline must be in the future")]
    DeadlineInPast,
    #[msg("The deadline has not passed yet")]
    NotExpired,
}
`,
  },
  {
    key: "sol-time-vault",
    title: "Time-Locked Vault",
    description: "Lock SOL for yourself until a date you choose; extend the lock any time, withdraw only after it ends",
    code: `use anchor_lang::prelude::*;

declare_id!("Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS");

#[program]
pub mod time_vault {
    use super::*;

    pub fn lock(ctx: Context<Lock>, amount: u64, unlock_at: i64) -> Result<()> {
        require!(amount > 0, VaultError::ZeroAmount);
        require!(unlock_at > Clock::get()?.unix_timestamp, VaultError::UnlockInPast);
        let cpi = anchor_lang::system_program::Transfer {
            from: ctx.accounts.owner.to_account_info(),
            to: ctx.accounts.vault.to_account_info(),
        };
        anchor_lang::system_program::transfer(
            CpiContext::new(ctx.accounts.system_program.to_account_info(), cpi),
            amount,
        )?;
        let v = &mut ctx.accounts.vault;
        v.owner = ctx.accounts.owner.key();
        v.amount = amount;
        v.unlock_at = unlock_at;
        v.bump = ctx.bumps.vault;
        Ok(())
    }

    /// Only ever later: the lock can be made longer, never shorter.
    pub fn extend(ctx: Context<Manage>, new_unlock_at: i64) -> Result<()> {
        let v = &mut ctx.accounts.vault;
        require!(new_unlock_at > v.unlock_at, VaultError::CannotShorten);
        v.unlock_at = new_unlock_at;
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>) -> Result<()> {
        require!(Clock::get()?.unix_timestamp >= ctx.accounts.vault.unlock_at, VaultError::StillLocked);
        let amount = ctx.accounts.vault.amount;
        **ctx.accounts.vault.to_account_info().try_borrow_mut_lamports()? -= amount;
        **ctx.accounts.owner.to_account_info().try_borrow_mut_lamports()? += amount;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Lock<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(init, payer = owner, space = 8 + Vault::INIT_SPACE, seeds = [b"vault", owner.key().as_ref()], bump)]
    pub vault: Account<'info, Vault>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Manage<'info> {
    pub owner: Signer<'info>,
    #[account(mut, seeds = [b"vault", owner.key().as_ref()], bump = vault.bump, has_one = owner)]
    pub vault: Account<'info, Vault>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, close = owner, seeds = [b"vault", owner.key().as_ref()], bump = vault.bump, has_one = owner)]
    pub vault: Account<'info, Vault>,
}

#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub owner: Pubkey,
    pub amount: u64,
    pub unlock_at: i64,
    pub bump: u8,
}

#[error_code]
pub enum VaultError {
    #[msg("The amount must be more than zero")]
    ZeroAmount,
    #[msg("The unlock time must be in the future")]
    UnlockInPast,
    #[msg("A lock can only be made longer")]
    CannotShorten,
    #[msg("The vault is still locked")]
    StillLocked,
}
`,
  },
];
