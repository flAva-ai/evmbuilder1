import { compileToAnchor } from "./anchor-compiler";
import { SOLANA_TEMPLATES } from "./templates";

export interface SolanaImportExample {
  key: string;
  title: string;
  blurb: string;
  code: string;
}

/** A hand-written program in the style most tutorials use: plain structs, Context<…>, require!, no node-specific conventions. */
const TODO = `use anchor_lang::prelude::*;

declare_id!("Todo111111111111111111111111111111111111111");

#[program]
pub mod todo_list {
    use super::*;

    pub fn create_list(ctx: Context<CreateList>, title: String) -> Result<()> {
        require!(title.len() <= 32, TodoError::TitleTooLong);
        let list = &mut ctx.accounts.list;
        list.owner = ctx.accounts.owner.key();
        list.title = title;
        list.open_items = 0;
        Ok(())
    }

    pub fn add_item(ctx: Context<Modify>) -> Result<()> {
        let list = &mut ctx.accounts.list;
        list.open_items = list.open_items.checked_add(1).ok_or(TodoError::TooMany)?;
        emit!(ItemAdded { list: list.key(), open_items: list.open_items });
        Ok(())
    }

    pub fn complete_item(ctx: Context<Modify>) -> Result<()> {
        let list = &mut ctx.accounts.list;
        require!(list.open_items > 0, TodoError::NothingToComplete);
        list.open_items -= 1;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct CreateList<'info> {
    #[account(init, payer = owner, space = 8 + 32 + 4 + 32 + 2)]
    pub list: Account<'info, TodoList>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Modify<'info> {
    #[account(mut, has_one = owner)]
    pub list: Account<'info, TodoList>,
    pub owner: Signer<'info>,
}

#[account]
pub struct TodoList {
    pub owner: Pubkey,
    #[max_len(32)]
    pub title: String,
    pub open_items: u16,
}

#[event]
pub struct ItemAdded {
    pub list: Pubkey,
    pub open_items: u16,
}

#[error_code]
pub enum TodoError {
    #[msg("The title can be at most 32 characters")]
    TitleTooLong,
    #[msg("Too many open items")]
    TooMany,
    #[msg("There is nothing to complete")]
    NothingToComplete,
}
`;

export const SOLANA_IMPORT_EXAMPLES: SolanaImportExample[] = [
  { key: "todo-list", title: "Todo list", blurb: "Plain tutorial-style Anchor: has_one, require!, an event and error codes", code: TODO },
  ...["sol-vault", "sol-poll"].map((k) => {
    const t = SOLANA_TEMPLATES.find((x) => x.key === k)!;
    const { nodes, edges } = t.build();
    return { key: k, title: t.title, blurb: t.description, code: compileToAnchor(nodes, edges).rust };
  }),
];
