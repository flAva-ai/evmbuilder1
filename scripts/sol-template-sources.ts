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
];
