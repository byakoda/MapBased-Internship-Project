using System;

namespace Basarsoft.Api.Rules
{
    /// <summary>
    /// Kategori kombinasyonu kuralları: Point kategorisi + Target kategorisi → Yasak mı?
    /// </summary>
    public class CategoryCombinationRule
    {
        public int Id { get; set; }
        public string PointCategory { get; set; } = "";
        public string TargetCategory { get; set; } = "";
        public bool IsForbidden { get; set; }
    }
}