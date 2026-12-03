/**
 * Built-in Samvok help, written to be read aloud by SAM. Each guide describes
 * how this application actually behaves. `destination` lets SAM offer a button
 * to the right screen.
 */
export interface Guide { key: string; title: string; body: string; destination?: string }

export const GUIDES: Guide[] = [
  {
    key: 'guide:modes', title: 'The three modes',
    body: 'Samvok has three modes. Customer mode is for shoppers: they choose a language and ask about products by voice. Shopkeeper mode is for the counter: you see what the customer said in your language, reply by voice, approve discounts and manage orders. Owner mode is for the shop owner: dashboard, inventory, employees, settings and AI configuration.',
    destination: 'modes',
  },
  {
    key: 'guide:approve-discount', title: 'How to approve a discount',
    body: 'When a customer asks for a discount, the request appears under Discount approvals on the Shopkeeper screen and under Approvals in Owner mode. Enter the percentage you agree to and press Approve, or press Reject. Samvok never approves more than the maximum discount set by the owner, and the customer hears the decision in their own language.',
    destination: 'approvals',
  },
  {
    key: 'guide:add-product', title: 'How to add a product',
    body: 'Open Owner mode and go to Inventory. Press Add product, then enter the name, category (for example shirt), colour, size, price in rupees and how many you have. Each size is a separate line. You can also tell SAM, for example: add 20 blue shirts size M at 450 rupees each. SAM will read it back and ask you to confirm before anything changes.',
    destination: 'inventory',
  },
  {
    key: 'guide:change-stock', title: 'Changing prices and stock',
    body: 'In Owner mode, Inventory lists every product with its price and stock. Change the number and press Save. Hide a product to stop customers seeing it without deleting its history. Only the owner can change prices or stock; shopkeepers can see them.',
    destination: 'inventory',
  },
  {
    key: 'guide:orders', title: 'How orders work',
    body: 'A customer builds a basket by voice, reviews it and presses Confirm. The order is saved as unpaid and stock is reduced at that moment. Payment happens at the counter; Samvok does not take payments. Staff can mark an order as handed over, or cancel it, which puts the stock back.',
    destination: 'orders',
  },
  {
    key: 'guide:low-stock', title: 'Low-stock warnings',
    body: 'A product is running low when its stock is at or below the warning level set in Owner settings (3 by default). The Owner dashboard lists low and out-of-stock items, and you can ask SAM: which products are running low?',
    destination: 'owner.overview',
  },
  {
    key: 'guide:employees', title: 'Employees and permissions',
    body: 'The owner can add shopkeepers under Employees, each with their own PIN. Shopkeepers can use the counter screen, reply to customers, manage orders and, if the owner allows it, approve discounts within the limit. Only the owner can change products, prices, settings, employees and AI configuration. Voice can never unlock these permissions; a PIN is always required.',
    destination: 'employees',
  },
  {
    key: 'guide:languages', title: 'Languages and voice',
    body: 'Customers choose their language on the customer screen. The shopkeeper language is set in Owner settings and can be changed on the counter screen. With a Sarvam API key, Samvok uses Saaras for speech recognition, Sarvam Translate and Bulbul voices. Without it, Samvok uses your browser’s speech features where available and clearly marks anything it cannot translate.',
    destination: 'ai',
  },
  {
    key: 'guide:sam', title: 'What SAM can do',
    body: 'SAM, the Samvok Assistant Manager, can take you to any screen, explain how to do things, tell you stock levels, today’s orders, low-stock items and pending approvals, and prepare inventory changes. SAM always reads changes back and asks you to confirm, and only the owner can confirm them. Tap Talk to SAM and speak; hands-free wake words are not available yet.',
  },
  {
    key: 'guide:payments', title: 'Payments',
    body: 'Samvok does not process payments. Confirmed orders are marked unpaid and the customer pays at the counter using your usual method.',
  },
  {
    key: 'guide:privacy', title: 'Privacy and security',
    body: 'API keys stay on the server. Staff sign in with a personal PIN, and important actions are recorded in the activity log. When an AI reasoning service is enabled, SAM sends it only your request, the screen you are on, your role, product category names and relevant help text, not customer conversations, prices or orders.',
  },
  {
    key: 'guide:setup', title: 'Setting up a new shop',
    body: 'On first start Samvok is empty. The setup guide asks for the shop name, the owner name and PIN, customer and shopkeeper languages, your products with prices and stock, the discount limit and any employees. You can skip products and add them later.',
    destination: 'setup',
  },
];
