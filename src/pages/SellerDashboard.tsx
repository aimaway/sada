import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Package,
  ShoppingCart,
  TrendingUp,
  AlertCircle,
  DollarSign,
  Plus,
  Eye,
  BarChart3,
} from 'lucide-react';
import { StatCard } from '../components/ui/StatCard';
import { RevenueChart } from '../components/ui/RevenueChart';
import { OrderStatusBadge } from '../components/ui/OrderStatusBadge';
import { useApp } from '../shared/context';
import { IS_DEMO } from '../shared/runtime';
import { ProStatus } from '../live/Pro';
import {
  formatMoney,
  seedSellerOrders,
  seedSellerProducts,
  SellerOrder,
  SellerProduct,
  usePortal,
} from '../shared/portalStore';

type DashboardData = {
  totalOrders: number;
  totalSales: number;
  pendingOrders: number;
  lowStockProducts: number;
  revenueData: Array<{ date: string; revenue: number }>;
  recentOrders: Array<{
    id: number;
    orderNumber: string;
    customerName: string;
    total: number;
    status: string;
    date: string;
  }>;
};

export function SellerDashboard() {
  const navigate = useNavigate();
  const { user } = useApp();
  const { rows: allOrders, loading: l1, error } = usePortal<SellerOrder>('seller.orders', seedSellerOrders);
  const { rows: products, loading: l2 } = usePortal<SellerProduct>('seller.products', seedSellerProducts);
  const loading = l1 || l2;
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    if (loading || error) return;
    const orders = allOrders.filter((o) => o.status !== 'cancelled');

    const dashboardData: DashboardData = {
      totalOrders: orders.length,
      totalSales: orders.reduce((sum, o) => sum + o.total, 0),
      pendingOrders: orders.filter((o) => ['pending', 'confirmed', 'processing'].includes(o.status)).length,
      lowStockProducts: products.filter((p) => p.stock < 5).length,
      revenueData: [...orders]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((o) => ({
          date: new Date(o.date).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }),
          revenue: o.total,
        })),
      recentOrders: [...orders]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5)
        .map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          total: o.total,
          status: o.status,
          date: o.date,
        })),
    };

    setData(dashboardData);
  }, [allOrders, products, loading, error]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600"></div>
          <p className="mt-4 text-sm text-slate-600">Chargement...</p>
        </div>
      </div>
    );
  }

  if (!data && !error) return null;

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <AlertCircle className="mx-auto h-12 w-12 text-red-500" />
          <p className="mt-4 text-sm text-slate-600">{error || 'Erreur lors du chargement des données'}</p>
        </div>
      </div>
    );
  }

  return (
    <main className="h-full overflow-y-auto bg-slate-50">
      <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
        {/* Header */}
        <header className="rounded-2xl bg-gradient-to-r from-slate-950 to-blue-950 p-6 text-white sm:p-8">
          <p className="text-sm text-blue-200">Espace professionnel</p>
          <h1 className="mt-2 text-2xl font-bold sm:text-3xl">Espace Vendeur</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-300">
            Gérez vos produits, vos commandes et votre activité.
          </p>
        </header>

        {!IS_DEMO && <ProStatus />}

        {/* Statistics Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            title="Commandes"
            value={data.totalOrders}
            subtitle="Total des commandes"
            icon={<ShoppingCart className="h-5 w-5" />}
            color="blue"
          />
          <StatCard
            title="Ventes"
            value={formatMoney(data.totalSales)}
            subtitle="Chiffre d'affaires total"
            icon={<DollarSign className="h-5 w-5" />}
            color="green"
          />
          <StatCard
            title="En attente"
            value={data.pendingOrders}
            subtitle="Commandes à traiter"
            icon={<AlertCircle className="h-5 w-5" />}
            color="orange"
          />
          <StatCard
            title="Stock faible"
            value={data.lowStockProducts}
            subtitle="Produits à réapprovisionner"
            icon={<Package className="h-5 w-5" />}
            color="red"
          />
        </section>

        {/* Main Content */}
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          {/* Revenue Chart */}
          <div className="xl:col-span-2">
            <RevenueChart data={data.revenueData} title="Analyse des ventes" />
          </div>

          {/* Quick Actions */}
          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900">Actions rapides</h2>
            <div className="mt-4 grid gap-3">
              <Link
                to="/seller/products/new"
                className="rounded-xl bg-blue-600 px-4 py-3 text-center text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                <Plus className="mr-2 inline-block h-4 w-4" />
                Ajouter un produit
              </Link>
              <Link
                to="/seller/orders"
                className="rounded-xl border border-slate-200 px-4 py-3 text-center text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Eye className="mr-2 inline-block h-4 w-4" />
                Voir les commandes
              </Link>
              <Link
                to="/seller/inventory"
                className="rounded-xl border border-slate-200 px-4 py-3 text-center text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Package className="mr-2 inline-block h-4 w-4" />
                Gérer le stock
              </Link>
              <Link
                to="/seller/analytics"
                className="rounded-xl border border-slate-200 px-4 py-3 text-center text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <BarChart3 className="mr-2 inline-block h-4 w-4" />
                Voir les statistiques
              </Link>
            </div>
          </div>
        </section>

        {/* Recent Orders */}
        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Commandes récentes</h2>
            <Link
              to="/seller/orders"
              className="text-sm font-medium text-blue-600 hover:text-blue-700"
            >
              Voir tout →
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wider text-slate-500">
                  <th className="pb-3 pr-4">Commande</th>
                  <th className="pb-3 pr-4">Client</th>
                  <th className="pb-3 pr-4">Total</th>
                  <th className="pb-3 pr-4">Statut</th>
                  <th className="pb-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50">
                    <td className="py-3 pr-4">
                      <Link
                        to={`/seller/orders/${order.id}`}
                        className="text-sm font-medium text-slate-900 hover:text-blue-600"
                      >
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="py-3 pr-4 text-sm text-slate-600">{order.customerName}</td>
                    <td className="py-3 pr-4 text-sm font-semibold text-slate-900">
                      {formatMoney(order.total)}
                    </td>
                    <td className="py-3 pr-4">
                      <OrderStatusBadge status={order.status as any} size="sm" />
                    </td>
                    <td className="py-3 text-sm text-slate-500">
                      {new Date(order.date).toLocaleDateString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
